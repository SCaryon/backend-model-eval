import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join,resolve,dirname} from 'node:path'
import {spawnSync} from 'node:child_process'
import {base,txt,hash,hashes,tree,stamp,sha,limits,raceBase} from '../common.mjs'
import {docker,imagePattern,fingerprint} from '../../repair/judge/build.mjs'
export {docker,imagePattern,fingerprint}
const maxBuffer=limits.outputMiB*1024*1024
function execute(folder,cwd,exe,args,env,sec){
 const p=spawnSync(exe,args,{cwd,env,encoding:'utf8',timeout:1000*sec,maxBuffer})
 if(p.error&&!['ETIMEDOUT','ENOBUFS'].includes(p.error.code))throw p.error
 const log=((p.stdout||'')+'\n'+(p.stderr||'')).replaceAll(folder,'[build]').replaceAll(process.env.HOME||'/Users/hidden','~')
  .replace(/\/(?:Users|home)\/[^/\s]+|\/(?:private\/)?var\/folders\/\S+/g,'[local]').trim()
 return {exit:p.status,error:p.error?.code??null,digest:sha(log),log:log.slice(-12000)}
}
export const driver=t=>t==='folio'?'repair/judge/folio.go.txt':t==='stream'?'lab/extend/stream.go.txt':'lab/business/drive.go.txt'
export function filesFor(t,overlay,{transfer=false}={}){
 const dir=base(t),files={}
 for(const k of tree(dir)){
  if(transfer&&k.endsWith('_test.go'))continue
  files[k]=fs.readFileSync(join(dir,k))
 }
 for(const [k,bytes] of Object.entries(overlay)){
  assert.match(k,/^(?:internal\/[a-z]+\/)?[A-Za-z][\w]*\.go$/)
  assert(Buffer.byteLength(bytes)<=limits.bytesPerFile)
  files[k]=bytes
 }
 return files
}
export function makeSource(folder,files){
 for(const [k,bytes] of Object.entries(files)){
  const f=join(folder,k)
  assert(resolve(f).startsWith(resolve(folder)+'/'))
  fs.mkdirSync(dirname(f),{recursive:true})
  fs.writeFileSync(f,bytes,{flag:'wx'})
 }
}
export function build(t,overlay,{tests=false,transfer=null}={}){
 const start=stamp()
 fs.mkdirSync('.local',{recursive:true})
 const root=fs.mkdtempSync(resolve('.local/lab150-build-'))
 try{
  const env={PATH:process.env.PATH,HOME:root,GOCACHE:resolve('.local/go-cache'),GOOS:'linux',GOARCH:'arm64',CGO_ENABLED:'0',
   GOPROXY:'off',GOSUMDB:'off',GOENV:'off',GOWORK:'off',GOTOOLCHAIN:'local'}
  const run=(dir,...args)=>execute(root,dir,'go',args,env,limits.build)
  const src=join(root,'business')
  makeSource(src,filesFor(t,overlay))
  const compiler=run(src,'version')
  assert.equal(compiler.exit,0)
  assert.match(compiler.log,/go1\.24\.3 (darwin|linux)\/arm64/)
  const target=run(src,'env','GOOS','GOARCH','CGO_ENABLED')
  assert.equal(target.log,'linux\narm64\n0')
  const [arch,server]=docker('info','--format','{{.Architecture}} {{.ServerVersion}}').split(' ')
  assert.match(arch,/^(arm64|aarch64)$/)
  function pack(from,kind,trial){
   const dir=join(root,kind)
   fs.mkdirSync(dir)
   const bin=join(dir,'server')
   const a=run(from,...(trial?['test','-vet=off','-c']:['build']),'-mod=readonly','-buildvcs=false','-trimpath','-o',bin,trial?'.':'./cmd/probe')
   if(a.exit!==0)return a
   fs.copyFileSync('stage1/Dockerfile',join(dir,'Dockerfile'))
   const image=docker('build','--pull=false','--network=none','--quiet',dir).split('\n').at(-1)
   assert.match(image,imagePattern)
   return {...a,image,binary:hash(bin)}
  }
  const info={task:t,started:start,content:fingerprint(overlay),source:hashes(src),driver:hash(driver(t)),compiler:compiler.log,target:target.log,server,platform:'linux/arm64'}
  if(tests){
   info.vet=run(src,'vet','-mod=readonly','./...')
   info.test=pack(src,'public',true)
  }
  for(const p of tree(src).filter(p=>p.endsWith('_test.go')))fs.unlinkSync(join(src,p))
  fs.mkdirSync(join(src,'cmd/probe'),{recursive:true})
  fs.copyFileSync(driver(t),join(src,'cmd/probe/main.go'))
  info.main=pack(src,'app',false)
  if(info.main.image){
   fs.copyFileSync('repair/judge/Race.Dockerfile',join(src,'Dockerfile'))
   assert(txt('repair/judge/Race.Dockerfile').includes('FROM '+raceBase+' AS builder'))
   const race=execute(root,src,'docker',['build','--network=none','--pull=false','--quiet','.'],process.env,limits.raceBuild)
   if(race.exit===0){
    race.image=race.log.split('\n').findLast(s=>imagePattern.test(s))
    assert.match(race.image,imagePattern)
   }else if(!/\.go:\d+|build constraints exclude|undefined:|not in std|compile:|import cycle/i.test(race.log)){
    throw Error('race build infrastructure: '+race.log.slice(-1000))
   }
   info.race={...race,context:hashes(src),base:raceBase}
  }
  if(transfer){
   const dir=join(root,'trial')
   makeSource(dir,filesFor(t,transfer,{transfer:true}))
   info.probe={...pack(dir,'probes',true),context:hashes(dir)}
  }
  info.ended=stamp()
  return info
 }finally{fs.rmSync(root,{recursive:true,force:true})}
}
export function inspectBuild(b,t,overlay,{tests=false,transfer=null}={}){
 assert.equal(b.task,t)
 assert.deepEqual(b.content,fingerprint(overlay))
 const sources=filesFor(t,overlay)
 assert.deepEqual(b.source,fingerprint(sources))
 assert.equal(b.driver,hash(driver(t)))
 assert.equal(b.platform,'linux/arm64')
 assert.match(b.compiler,/go1\.24\.3 (darwin|linux)\/arm64/)
 assert.equal(b.target,'linux\narm64\n0')
 assert(Date.parse(b.ended)>=Date.parse(b.started))
 assert(b.main&&!!b.main.image===!!b.race)
 assert.equal(!!b.probe,!!transfer)
 assert.equal(!!b.test,tests);assert.equal(!!b.vet,tests)
 if(b.race){
  const set=Object.fromEntries(Object.entries(sources).filter(([k])=>!k.endsWith('_test.go')))
  set.Dockerfile=txt('repair/judge/Race.Dockerfile')
  set['cmd/probe/main.go']=txt(driver(t))
  assert.deepEqual(b.race.context,fingerprint(set))
  assert.equal(b.race.base,raceBase)
 }
 if(transfer)assert.deepEqual(b.probe.context,fingerprint(filesFor(t,transfer,{transfer:true})))
 for(const k of ['main','test','probe','race','vet']){
  const o=b[k]
  if(!o)continue
  if(o.log.length<12000)assert.equal(o.digest,sha(o.log))
  if(k==='vet')continue
  assert.equal(o.exit===0,!!o.image)
  if(o.image){assert.match(o.image,imagePattern);if(k!=='race')assert.match(o.binary,/^[a-f0-9]{64}$/)}
 }
}
