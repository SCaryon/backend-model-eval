import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import fs from 'node:fs'
import {join,dirname} from 'node:path'
import {gzipSync,gunzipSync} from 'node:zlib'

export const home='runs/field-130'
export const tasks=['works','relay']
export const profiles=JSON.parse(fs.readFileSync('compat/plan.json')).candidates
export const anchors=['astra63-low','astra63-high','neon-low','neon-high']
export const limits={develop:2700,build:130,test:120,process:140,works:30,relay:55,outputMiB:4,bytesPerFile:1048576,maxNew:24,ram:128,cpu:1,pids:96,repeats:5}
export const sha=b=>createHash('sha256').update(b).digest('hex')
export const hash=f=>sha(fs.readFileSync(f))
export const read=f=>JSON.parse(f.endsWith('.gz')?gunzipSync(fs.readFileSync(f)):fs.readFileSync(f,'utf8'))
export function write(f,v,update=false){
 fs.mkdirSync(dirname(f),{recursive:true})
 const bytes=f.endsWith('.gz')?gzipSync(JSON.stringify(v),{level:9}):JSON.stringify(v,null,2)+'\n'
 const target=update?f+'.'+randomUUID()+'.tmp':f
 fs.writeFileSync(target,bytes,{flag:'wx',mode:0o600})
 if(update)fs.renameSync(target,f)
}
export function tree(dir){
 const paths=[]
 const walk=base=>{
  for(const d of fs.readdirSync(join(dir,base),{withFileTypes:true})){
   if(d.name==='.DS_Store')continue
   const p=join(base,d.name)
   if(d.isDirectory())walk(p)
   else{assert(d.isFile()&&fs.lstatSync(join(dir,p)).nlink===1,'requires an ordinary file '+p);paths.push(p)}
  }
 }
 walk('')
 return paths.sort()
}
export const hashes=dir=>Object.fromEntries(tree(dir).map(s=>[s,hash(join(dir,s))]))
export const taskDir=task=>{assert(tasks.includes(task));return 'field/tasks/'+task}
export const eligible=(task,path)=>new RegExp('^'+task+'/[A-Za-z][A-Za-z0-9_]{0,119}\\.go$').test(path)&&!path.endsWith('/history_test.go')&&path!=='relay/types.go'
export const stamp=()=>new Date().toISOString()
export const version='1.3.0'
