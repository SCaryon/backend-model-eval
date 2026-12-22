// Default work orders for subsequent comparisons. This entry point has
// no model client. A developer supplies a completed project for acceptance.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {regular,tickets,base,hashes,raw,shaObj,read} from './common.mjs'
import {names} from './business/catalog.mjs'
import {suite} from './business/plan.mjs'
import {portable} from './business/reference.mjs'
import {assignments,validate} from './pilot/plan.mjs'
import {campaignLock,inspectFiles} from './pilot/collect.mjs'
import {observe,ledger,guard} from './runtime/observe.mjs'

export function catalog(){
 const jobs=assignments()
 return regular.map(task=>({task,code:tickets[task][0],name:tickets[task][1],path:base(task),variants:names(task),jobs:jobs.filter(j=>j.task===task)}))
}

// Historical rows are only a sensitivity check. Never count them as new development.
export function history(){
 const old=file=>read('runs/workshop-160/'+file+'.json').rows
 const rows=[...old('pilot'),...old('expansion')]
 const revised=new Map(old('relay').filter(r=>r.original).map(r=>[r.original,r.score.quality]))
 return catalog().map(({task,code,name,variants})=>{
  const group=rows.filter(r=>r.job.task===task)
  const all=group.map(r=>task==='restore'?revised.get(r.job.id):r.score.quality)
  const valid=all.filter(q=>q.valid)
  const hits=q=>q.rows.filter(v=>variants.includes(v.variant)&&v.state==='caught').length
  for(const q of valid)assert.equal(hits(q),q.detected-4)
  return {task,code,name,variants,total:all.length,valid:valid.length,perfect:valid.filter(q=>hits(q)===4).length,
   caught:variants.map(v=>valid.filter(q=>q.rows.some(r=>r.variant===v&&r.state==='caught')).length)}
 })
}

export function accept(code,folder){
 const task=catalog().find(t=>t.code===code)?.task
 assert(task&&folder,'expected R-407 or B-552 and a complete project directory')
 assert(!fs.existsSync(campaignLock),'development still in progress')
 const cfg=validate()
 const {sources,problems}=inspectFiles(folder,task,cfg.tasks[task])
 assert.deepEqual(problems,[])
 const id='regular-'+task+'-'+shaObj(hashes(folder)).slice(0,16)
 const options={tests:true,transfer:portable(task,sources)}
 const run=()=>observe({id,task,overlay:sources,suite:suite(task),options,book:ledger(),live:true})
 const r=guard('regular',true,run)
 return {id,path:raw+'/'+id,score:r.score,runs:r.runs}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [, ,mode='list',code,folder]=process.argv
 if(mode==='list')for(const t of catalog())console.log(t.code,t.name,t.path,t.variants.join(' / '))
 else if(mode==='history')for(const t of history())console.log(t.code,t.name,t.perfect+'/'+t.valid,'全检出',t.variants.map((v,i)=>v+' '+t.caught[i]+'/'+t.valid).join('，'))
 else if(mode==='accept')console.log(JSON.stringify(accept(code,folder),null,2))
 else throw Error('use list, history or accept CODE DIR')
}
