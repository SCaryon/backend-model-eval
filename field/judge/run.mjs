import fs from 'node:fs'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {hash,limits,read,sha,write} from '../lib.mjs'
import {build,runBox} from './box.mjs'
import {inputs,reportRun,testStatus,assess,checkSet} from './inspect.mjs'

// Record each completed process immediately. A restart never selects a
// faster sample or repeats a failed verdict. Builds and runs use distinct files.
export function evaluate(dir,task,changes,{phase='all'}={}){
 const content=Object.fromEntries(Object.entries(changes).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,sha(v)]))
 const execute=(name,fn)=>{
  const path=join(dir,name+'.json.gz')
  if(!fs.existsSync(path))write(path,fn())
  return read(path)
 }
 const b=execute('build',()=>({...build(task,changes),task,content}))
 assert.deepEqual(b.content,content)
 assert.equal(b.task,task)
 if(b.test.image){
  const t=execute('test',()=>runBox(b.test.image,'test'))
  testStatus(task,t,b)
 }
 if(b.app.image){
  const r=execute('main',()=>runBox(b.app.image,task,inputs(task)))
  reportRun(task,r,b)
  if(phase==='base'&&task==='relay')return
  if(task==='relay')for(let i=1;i<=limits.repeats;i++){
   const q=execute('load-'+i,()=>runBox(b.app.image,task,inputs(task,true)))
   reportRun(task,q,b,true)
  }
 }
 return verify(dir,task)
}
export function loadData(dir,task){
 const get=n=>read(join(dir,n+'.json.gz'))
 const b=get('build')
 assert.equal(b.task,task)
 const data={build:b}
 if(b.test.image)data.test=get('test')
 if(b.app.image){
  data.main=get('main')
  if(task==='relay')data.rounds=Array.from({length:limits.repeats},(_,i)=>get('load-'+(i+1)))
 }
 return data
}
export function verify(dir,task,allocated){
 const data=loadData(dir,task)
 checkSet(data,allocated)
 return assess(task,data)
}
