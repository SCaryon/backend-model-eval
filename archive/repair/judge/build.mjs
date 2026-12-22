import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join,resolve,dirname} from 'node:path'
import {execFileSync,spawnSync} from 'node:child_process'
import {taskDir,external,hash,txt,sha,stamp,limits,tree,hashes,raceBase,eligible,forbidden} from '../lib.mjs'
import {instrument} from '../control/source.mjs'

const maxBuffer=limits.outputMiB*1024*1024
export const docker=(...args)=>execFileSync('docker',args,{timeout:90000,encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer}).trim()
export const imagePattern=/^sha256:[0-9a-f]{64}$/
function execute(folder,cwd,exe,args,env,limit){
 const p=spawnSync(exe,args,{cwd,env,encoding:'utf8',timeout:limit*1000,maxBuffer})
 if(p.error&&!['ETIMEDOUT','ENOBUFS'].includes(p.error.code))throw p.error
 const log=(String(p.stdout||'')+'\n'+String(p.stderr||'')).replaceAll(folder,'[build]').replaceAll(process.env.HOME||'/Users/hidden','~')
  .replace(/\/(?:Users|home)\/[^/\s]+|\/(?:private\/)?var\/folders\/\S+/g,'[local]').trim()
 return {exit:p.status,error:p.error?.code??null,digest:sha(log),log:log.slice(-12000)}
}
export const fingerprint=changes=>Object.fromEntries(Object.keys(changes).sort().map(f=>[f,sha(changes[f])]))
export function build(task,files,{control=false,skipProbe=false}={}){
 const head=stamp()
 fs.mkdirSync('.local',{recursive:true})
 const root=fs.mkdtempSync(resolve('.local/repair-build-'))
 const src=join(root,'src')
 const testFiles=Object.fromEntries(Object.entries(files).filter(([p])=>external(p)))
 const make=(dir,entries)=>{
  fs.cpSync(taskDir(task),dir,{recursive:true})
  for(const [p,data] of Object.entries(entries)){
   assert.match(p,/^(?:internal\/[a-z]+\/)?[A-Za-z][\w]*\.go$/)
   assert(Buffer.byteLength(data)<=limits.bytesPerFile)
   fs.mkdirSync(join(dir,dirname(p)),{recursive:true})
   fs.writeFileSync(join(dir,p),data)
  }
 }
 if(!control)for(const [path,bytes] of Object.entries(files)){
  assert(eligible(task,path)&&!forbidden(String(bytes)))
 }
 make(src,files)
 const env={PATH:process.env.PATH,HOME:root,GOCACHE:resolve('.local/go-cache'),GOOS:'linux',GOARCH:'arm64',CGO_ENABLED:'0',GOPROXY:'off',GOSUMDB:'off',GOENV:'off',GOWORK:'off',GOTOOLCHAIN:'local'}
 const go=(dir,...args)=>execute(root,dir,'go',args,env,limits.build)
 const compiler=go(src,'version')
 assert.equal(compiler.exit,0)
 assert.match(compiler.log,/go1\.24\.3 /)
 const [arch,server]=docker('info','--format','{{.Architecture}} {{.ServerVersion}}').split(' ')
 assert.match(arch,/^(arm64|aarch64)$/)
 const pack=(cwd,label,kind)=>{
  const folder=join(root,label)
  fs.mkdirSync(folder)
  const binary=join(folder,'server')
  const test=kind==='test'
  const result=go(cwd,...(test?['test','-vet=off','-c']:['build']),'-mod=readonly','-buildvcs=false','-trimpath','-o',binary,test?'.':'./cmd/probe')
  if(result.exit!==0)return result
  fs.copyFileSync('stage1/Dockerfile',join(folder,'Dockerfile'))
  const image=docker('build','--pull=false','--network=none','--quiet',folder).split('\n').at(-1)
  assert.match(image,imagePattern)
  return {...result,image,sha256:hash(binary)}
 }
 const info={task,started:head,content:fingerprint(files),compiler:compiler.log,server,platform:'linux/arm64',
  vet:go(src,'vet','-mod=readonly','./...'),test:pack(src,'public','test')}
 fs.mkdirSync(join(src,'cmd/probe'),{recursive:true})
 fs.copyFileSync('repair/judge/'+task+'.go.txt',join(src,'cmd/probe/main.go'))
 info.main=pack(src,'private','app')
 if(info.main.image){
  // Only the task under examination and the fixed driver enter the race build context.
  for(const f of tree(src).filter(f=>f.endsWith('_test.go')))fs.unlinkSync(join(src,f))
  fs.copyFileSync('repair/judge/Race.Dockerfile',join(src,'Dockerfile'))
  assert(txt('judge/Race.Dockerfile').includes('FROM '+raceBase+' AS builder'))
  const race=execute(root,src,'docker',['build','--network=none','--pull=false','--quiet','.'],process.env,limits.raceBuild)
  if(race.exit===0){
   race.image=race.log.split('\n').findLast(s=>imagePattern.test(s))
   assert.match(race.image,imagePattern)
  }else if(!/\.go:\d+|build constraints exclude|undefined:|not in std|compile:|import cycle/i.test(race.log)){
   throw Error('race build infrastructure: '+race.log.slice(-1300))
  }
  info.race={...race,context:hashes(src),base:raceBase}
 }
 if(!skipProbe&&Object.keys(testFiles).length){
  const copy=join(root,'transfer')
  const changes=instrument(task,testFiles)
  make(copy,changes)
  info.probe={...pack(copy,'transfer-image','test'),overlay:fingerprint(changes)}
 }
 info.ended=stamp()
 fs.rmSync(root,{recursive:true,force:true})
 return info
}
