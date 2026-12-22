import fs from 'node:fs'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {read,at,hash,request} from './common.mjs'
import {plan} from './business/scenarios.mjs'
import {sampleNames as cases} from './extra/models.mjs'
import {cursorPlan} from './extra/protocol-check.mjs'
import {file as extraFile,validation} from './extra/run.mjs'
import {resultFile} from './pilot/evaluate.mjs'
import {controls} from './business/calibrate.mjs'
import {outFile,controlFile} from './extend/run.mjs'
import {examples,sample} from './examples.mjs'

function select(id){
 for(const path of [resultFile,controls,outFile,controlFile,extraFile,validation]){
  const r=read(path).rows.find(row=>(row.id??row.job?.id)===id)
  if(r)return r
 }
 throw Error('未收录该编号')
}
export function inspect(id,arg,n=1){
 if(id==='example'){
  const excerpt=sample()
  assert(Object.hasOwn(examples,arg),'选择 '+Object.keys(examples).join(' / '))
  return {source:excerpt.source,...examples[arg],...excerpt.rows[arg]}
 }
 const r=select(id),s=r.score,task=r.task??r.job?.task
 if(!arg)return {id,task,job:r.job,files:r.m?.changed,submitted:r.m?.submitted,runs:r.runs,digest:r.digest,
  main:s?.pass,rounds:s?.main.map(t=>({pass:t.pass,n:t.observations,issues:t.issues.length,first:t.issues[0]})),
  race:s?.race?.pass,alarm:s?.race?.race,quality:s?.quality?.rows,recurring:s?.recurring}
 assert(s,'无验收记录')
 if(arg==='files')return r.records
 assert(Number.isInteger(n)&&n>=1&&n<=3)
 const point=task==='desk'&&/^[a-z]+-\d{3}$/.test(arg)
 if(point){
  const p=id.startsWith('y-')||['ycheck-original','ycheck-corrected'].includes(id)?cursorPlan(n):plan(n)
  const i=p.facts.findIndex(x=>x.id===arg)
  assert(i!==-1)
  const fact=p.facts[i]
  const channel='main-'+n
  const f=request(id,channel)
  const out={id,n,step:p.input.Ops[i],expected:fact,issue:s.main[n-1]?.issues.find(x=>x.id===arg)??null}
  if(!fs.existsSync(f))return {...out,notice:'此副本未装入原始响应。完整 ZIP 内可查看每个实际字段。'}
  assert.equal(hash(f),r.records[channel+'.json.gz'])
  const data=at(id,channel)
  try{out.actual=JSON.parse(data.stdout)[i]}catch{out.exit=data.exit;out.stderr=data.stderr.slice(-1200)}
  return out
 }
 const key=cases.includes(arg)?'probe-'+arg+'-'+n:arg
 const name=key+'.json.gz'
 assert(Object.hasOwn(r.records,name),'没有此记录，使用 files 查看列表')
 const file=request(id,key)
 assert(fs.existsSync(file),'此记录位于 v1.5.0 完整 ZIP 内')
 assert.equal(hash(file),r.records[name])
 return read(file)
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [id,arg,n]=process.argv.slice(2)
 console.log(JSON.stringify(inspect(id,arg,n?Number(n):1),null,2))
}
