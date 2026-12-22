// Inspect changes once, before discarding the ephemeral workspace. Only an
// independently recognized tool output can be omitted from the Go patch.
import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {basename,dirname,join} from 'node:path'
import {digest,walk,hash,sha,stamp,targets,write,assertOrigin,goBin} from './lib.mjs'
export const testFile=p=>p.endsWith('_test.go')
export const maxBytes=1048576
export const allowed=(spec,p)=>Object.hasOwn(spec.packages,dirname(p))&&/^[A-Za-z][A-Za-z0-9_]*\.go$/.test(basename(p))&&basename(p)!=='v19_private_test.go'
export const forbidden=s=>/^\s*\/\/\s*(?:go:|\+build\b)/m.test(s)||/\bfunc\s+(?:TestMain|TestV19\w*)\s*\(/.test(s)
const configFile=p=>/(?:^|\/)(?:go\.(?:mod|sum|work|work\.sum)|\.git(?:\/.*)?|\.gitignore|\.gitattributes|Makefile|Dockerfile|vendor(?:\/.*)?)$/i.test(p)
const sourceFile=p=>/\.(?:go|asm|[scho]|cc|cpp|hxx|cxx|syso|f|for|f90|m|sh|json|yml|yaml|proto|toml|sql|js|ts|py|a|so|dylib|mod|sum|work)$/i.test(p)
function goBinary(f,n,packages){
 if(n<4)return false
 const header=Buffer.alloc(4),fd=fs.openSync(f,'r')
 try{fs.readSync(fd,header,0,4,0)}finally{fs.closeSync(fd)}
 if(!['7f454c46','cffaedfe','feedfacf','cefaedfe','feedface'].includes(header.toString('hex'))&&header.toString('ascii',0,2)!=='MZ')return false
 try{
  // Read build information only. Never execute a submitted binary.
  const info=execFileSync(goBin(),['version','-m',f],{encoding:'utf8',timeout:8000,maxBuffer:524288,stdio:['ignore','pipe','ignore'],env:{...process.env,GOWORK:'off',GOENV:'off',GOPROXY:'off',GOTOOLCHAIN:'local'}})
  const id=info.match(/^\s*path\t([^\r\n]+)/m)?.[1]
  return !!id&&packages.some(p=>id.endsWith('/'+p+'.test'))
 }catch{return false}
}
function classify(f,entry,packages,roots){
 const {p,size}=entry
 if(sourceFile(p)||configFile(p))return null
 for(const root of roots)if(p.startsWith(root+'/')){
  const name=p.slice(root.length+1)
  if(name==='README'||name==='trim.txt'&&/^\d+\s*$/.test(size<64?fs.readFileSync(f,'utf8'):'')||
   /^([0-9a-f]{2})\/\1[0-9a-f]{62}-[ad]$/.test(name))return 'go-cache'
 }
 if(goBinary(f,size,packages))return 'go-test-binary'
 if(size<=maxBytes&&(/\.log$/.test(p)||/^\.baseline$/.test(basename(p))||/^(?:test|go-test)(?:\.out|\.txt)$/.test(basename(p)))){
  const s=fs.readFileSync(f,'utf8')
  if(/^--- (?:FAIL|PASS): Test\w+/m.test(s)&&/^(FAIL|PASS)\r?$/m.test(s)&&!s.includes('\0'))return 'go-test-log'
 }
 return null
}
export function inspectFiles(dir,spec){
 dir=assertOrigin(dir)
 const starter=spec.starter,packages=targets(spec),entries=walk(dir)
 const cacheDirs=entries.filter(({p,size,regular})=>regular&&size<2048&&p.endsWith('/README')&&!Object.hasOwn(starter,p)&&
  fs.readFileSync(join(dir,p),'utf8').startsWith('This directory holds cached build artifacts from the Go build system.')).map(e=>dirname(e.p))
 const sources={},problems=new Set(),excluded=[],blocked=[],seen=new Set()
 const reject=(p,reason)=>{problems.add(reason);blocked.push({path:p,reason})}
 for(const e of entries){
  const {p,size,regular}=e,file=join(dir,p),known=Object.hasOwn(starter,p)
  seen.add(p)
  if(!regular){reject(p,'invalid-tree');continue}
  const h=hash(file)
  if(known&&h===starter[p])continue
  if(known&&(!allowed(spec,p)||testFile(p))){reject(p,'protected-file');continue}
  if(!known&&!allowed(spec,p)){
   const kind=classify(file,e,packages,cacheDirs)
   if(kind)excluded.push({pathHash:sha(p),kind,size,hash:h})
   else reject(p,'protected-file')
   continue
  }
  if(size>maxBytes){reject(p,'oversize');continue}
  const data=fs.readFileSync(file)
  if(sha(data)!==h){reject(p,'unstable-file');continue}
  if(forbidden(data.toString()))reject(p,'unsupported-build')
  sources[p]=data
 }
 for(const k of Object.keys(starter))if(!seen.has(k))reject(k,'missing-file')
 const changed=Object.keys(sources)
 if(changed.length>24)problems.add('too-many-files')
 if(!changed.some(p=>!testFile(p)))problems.add('no-implementation')
 if(!changed.some(testFile))problems.add('no-new-test')
 const artifacts={counts:{},bytes:0,digest:digest(excluded)}
 for(const item of excluded){
  artifacts.counts[item.kind]=(artifacts.counts[item.kind]||0)+1
  artifacts.bytes+=item.size
 }
 const frozen=Object.fromEntries(changed.map(p=>[p,sha(sources[p])]))
 return {sources,excluded,receipt:{at:stamp(),starter:digest(starter),frozen,problems:[...problems],blocked,artifacts,clean:!excluded.length&&!blocked.length}}
}
export function capture(dir,spec,dest){
 const {sources,excluded,receipt}=inspectFiles(dir,spec)
 fs.mkdirSync(dest,{mode:0o700})
 for(const [p,data]of Object.entries(sources)){
  const file=join(dest,'files',p+'.txt')
  fs.mkdirSync(dirname(file),{recursive:true})
  fs.writeFileSync(file,data,{flag:'wx',mode:0o600})
 }
 write(join(dest,'artifacts.json.gz'),excluded)
 write(join(dest,'receipt.json'),receipt)
 return receipt
}
