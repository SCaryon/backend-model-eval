import assert from 'node:assert/strict'
import fs from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {root,raw,tasks,hash,request,read} from './common.mjs'
import {examplesFile,inspectPoint,topic,id} from './snapshots.mjs'
import {names} from './business/catalog.mjs'

export function select(key){
 for(const f of ['controls','pilot','expansion','supplement','relay']){
  const p=root+'/'+f+'.json'
  if(!fs.existsSync(p))continue
  const r=read(p).rows.find(k=>id(k)===key)
  if(r)return r
 }
 throw Error('未收录该编号。请用 trials.csv 中的 id 或校准编号。')
}
export function inspect(key,arg,n=1){
 if(key==='status'){
  const d=read(root+'/decision.json'),idx=read(root+'/index.json')
  const phases=['pilot','expansion'].map(phase=>{
   const x=read(root+'/'+phase+'.json')
   return {phase,developed:x.rows.length,submitted:x.rows.filter(r=>r.m.submitted).length,
    delivered:x.rows.filter(r=>r.score?.ready).length,containers:x.containers}
  })
  return {phases,expanded:d.allowed,totals:idx.totals,evidenceDirectory:fs.existsSync(raw)}
 }
 if(key==='example'){
  assert(tasks.includes(arg),'选择 '+tasks.join(' / '))
  return read(examplesFile).starters.find(x=>x.task===arg)
 }
 if(key==='gates')return read(root+'/decision.json')
 const r=select(key),s=r.score,task=topic(r)
 if(!arg)return {id:key,task,job:r.job,files:r.m?.changed,submitted:r.m?.submitted,runs:r.runs,digest:r.digest,
  tested:s?.tested,main:s?.pass,ready:s?.ready,rounds:s?.main.map(t=>({pass:t.pass,checks:t.checks,first:t.issues[0],issues:t.issues.length,groups:t.groups})),
  race:s?.race?.pass,alarm:s?.race?.race,quality:s?.quality,recurring:s?.recurring,original:r.original,processes:r.channels}
 if(arg==='files')return {submission:r.submission,records:r.records}
 if(arg==='samples')return read(examplesFile).failures[key]??[]
 assert(s,'本次没有验收记录')
 assert(Number.isInteger(n)&&n>=1&&n<=3,'轮次选择 1、2、3')
 if(/^[a-z]+-\d{3,}$/.test(arg)&&!arg.startsWith('probe-'))return inspectPoint(r,arg,n)
 const channel=['control',...names(task)].includes(arg)?'probe-'+arg+'-'+n:arg
 const name=channel+'.json.gz'
 assert(Object.hasOwn(r.records,name),'该编号没有这一记录，使用 files 查看列表')
 const file=request(key,channel)
 assert(fs.existsSync(file),'查看原始响应需使用本版 Release 中的完整 ZIP')
 assert.equal(hash(file),r.records[name])
 return read(file)
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [key,arg,n]=process.argv.slice(2)
 console.log(JSON.stringify(inspect(key,arg,n?Number(n):1),null,2))
}
