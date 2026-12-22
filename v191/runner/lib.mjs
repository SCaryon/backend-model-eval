import assert from 'node:assert/strict'
import fs from 'node:fs'
import {createHash,randomUUID} from 'node:crypto'
import {dirname,join,resolve,delimiter} from 'node:path'
import {gzipSync,gunzipSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'
import {homedir} from 'node:os'
export const version='1.9.1'
export const policy=Object.freeze({minutes:45,ram:320,raceRam:768,seconds:60,cpus:2,repeats:3,lanes:3,attempts:1})
export const source=fileURLToPath(new URL('../',import.meta.url))
export const sha=b=>createHash('sha256').update(b).digest('hex')
export const digest=value=>sha(JSON.stringify(value))
export const sorted=map=>Object.fromEntries(Object.keys(map).sort().map(k=>[k,map[k]]))
export const stamp=()=>new Date().toISOString()
export const read=f=>JSON.parse(f.endsWith('.gz')?gunzipSync(fs.readFileSync(f)):fs.readFileSync(f,'utf8'))
export function write(f,v,update=false){
 fs.mkdirSync(dirname(f),{recursive:true})
 const p=update?f+'.'+randomUUID():f
 const s=f.endsWith('.gz')?gzipSync(JSON.stringify(v)):JSON.stringify(v,null,2)+'\n'
 fs.writeFileSync(p,s,{mode:0o600,flag:'wx'})
 if(update)fs.renameSync(p,f)
}
export function hash(f){
 const fd=fs.openSync(f,'r'),h=createHash('sha256'),buf=Buffer.allocUnsafe(65536)
 try{let n;while((n=fs.readSync(fd,buf,0,buf.length,null)))h.update(buf.subarray(0,n))}
 finally{fs.closeSync(fd)}
 return h.digest('hex')
}
export function walk(root){
 const files=[]
 function visit(rel){
  for(const n of fs.readdirSync(join(root,rel))){
   const p=join(rel,n),s=fs.lstatSync(join(root,p))
   if(s.isDirectory())visit(p)
   else files.push({p,regular:s.isFile()&&s.nlink===1,size:s.size})
  }
 }
 visit('')
 return files.sort((a,b)=>a.p<b.p?-1:a.p>b.p?1:0)
}
export function hashes(dir){
 return Object.fromEntries(walk(dir).map(({p,regular})=>{
  assert(regular,'unsupported input file '+p)
  return [p,hash(join(dir,p))]
 }))
}
export function validPath(p){
 assert(typeof p==='string'&&p.length>0&&!p.includes('\\')&&p.split('/').every(k=>k&&k!=='.'&&k!=='..'),'invalid project-relative path')
 return p
}
export function targets(spec){
 const names=Object.keys(spec.packages)
 assert(names.length&&names.every(p=>/^[a-zA-Z0-9_./-]+$/.test(validPath(p))))
 assert.equal(new Set(names.map(n=>n.split('/').at(-1))).size,names.length,'ambiguous Go test binary names')
 return names
}
export function assertOrigin(dir){
 const real=fs.realpathSync(dir)
 assert(!fs.lstatSync(dir).isSymbolicLink()&&fs.statSync(dir).isDirectory())
 return real
}
export const main=meta=>process.argv[1]&&resolve(process.argv[1])===fileURLToPath(meta.url)
function executable(p){
 try{fs.accessSync(p,fs.constants.X_OK);return fs.statSync(p).isFile()}catch{return false}
}
export function goBin(env=process.env){
 const explicit=env.GO_BIN?.trim()
 if(explicit)return explicit
 const exe=process.platform==='win32'?'go.exe':'go'
 for(const dir of (env.PATH||'').split(delimiter).filter(Boolean)){
  const candidate=join(dir,exe)
  if(executable(candidate))return candidate
 }
 const home=env.HOME||homedir()
 const fallbacks=['/opt/homebrew/bin/go','/usr/local/go/bin/go','/usr/local/bin/go',join(home,'go','bin',exe)]
 try{
  const sdk=join(home,'sdk')
  if(fs.existsSync(sdk)){
   const versions=fs.readdirSync(sdk).filter(n=>/^go\d/.test(n)).sort((a,b)=>b.localeCompare(a,undefined,{numeric:true}))
   for(const v of versions)fallbacks.push(join(sdk,v,'bin',exe))
  }
 }catch{}
 for(const candidate of fallbacks)if(executable(candidate))return candidate
 return 'go'
}
