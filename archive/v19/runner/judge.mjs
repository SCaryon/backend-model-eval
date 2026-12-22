// Work exclusively on sealed submissions, sorted by a fresh anonymous identifier.
// Persist the business verdicts before linking them to model names.
import fs from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {probe} from './box.mjs'
import {tests,checkRun} from '../controls/probes.mjs'
import {read,write,hash,stamp,sha,external} from './lib.mjs'
import {collectAll} from './submission.mjs'
import {root,packages,policy} from '../catalog.mjs'
import {validate,controls,signature} from './plan.mjs'
import {campaignLock} from './collect.mjs'

export const frozen=root+'/anonymous.json'
export const evidence=id=>root+'/evidence/'+id+'.json.gz'
const attempt=({job,m,changes})=>{
 const id=sha('blind/v19/'+m.workspaceHash).slice(0,14)
 const absent=!m.timedOut&&(m.code!==0||!m.completed||m.reroutes.length>0||m.problems.includes('model-mismatch'))
 const status=absent?'missing':m.timedOut||m.elapsedMS>policy.minutes*60000?'timeout':m.submitted?'ready':'scope'
 return {id,task:job.task,status,changes}
}
const separate=(changes,self)=>Object.fromEntries(Object.entries(changes).filter(([p])=>external(p)===self))
function collect({id,task,status,changes}){
 const row={id,task,status}
 if(status!=='ready')return row
 row.exam=probe(task,'before',separate(changes,false))
 row.self=probe(task,'before',changes,false)
 row.backtest=probe(task,'before',separate(changes,true),false,false)
 return row
}
const plus=(a,b)=>a.filter(n=>!b.includes(n))
export function decide({id,task,status,changes},record,cfg){
 assert.equal(record.id,id);assert.equal(record.task,task);assert.equal(record.status,status)
 const r={id,task,status,delivered:status==='missing'?null:false,issues:[],newTests:[],regression:'untested'}
 if(status!=='ready'){r.issues.push(status);return r}
 const history=read(controls(task)).after
 const expected=folder=>tests(history.results.find(v=>v.folder===folder),'PASS').filter(n=>!n.startsWith('TestV19'))
 for(const [track,x] of Object.entries({exam:record.exam,self:record.self,backtest:record.backtest})){
  assert.equal(x.task,task);assert.equal(x.side,'before');assert.equal(x.exam,track==='exam')
  const files={...cfg.tasks[task]}
  const overlay=track==='self'?changes:separate(changes,track==='backtest')
  for(const [k,b] of Object.entries(overlay))files[k]=sha(b)
  if(x.exam)for(const folder of packages(task)){
   files[folder+'/v19_private_test.go']=sha(fs.readFileSync('v19/observe/'+task+'.go.txt','utf8').replace(/^package v1\n/,'package '+folder.split('/').at(-1)+'\n'))
  }
  assert.equal(x.tree,signature(Object.fromEntries(Object.keys(files).sort().map(k=>[k,files[k]]))))
  if(x.image.error){
   assert.equal(x.results.length,0)
   if(track==='backtest')r.regression='incompatible'
   else r.issues.push(track+'-compile')
   continue
  }
  const ok=checkRun(x,track!=='backtest')
  if(track==='backtest'){
   r.regression=ok?'not-reproduced':x.results.some(v=>tests(v,'FAIL').some(n=>r.newTests.includes(v.folder+'/'+n)))?'reproduced':'inconclusive'
   continue
  }
  for(const v of x.results){
   const passed=tests(v,'PASS'), prior=expected(v.folder)
   if(plus(prior,passed).length)r.issues.push('history-incomplete')
   if(track==='self'&&v.round===1)r.newTests.push(...plus(passed,prior).map(n=>v.folder+'/'+n))
   for(const n of tests(v,'FAIL'))r.issues.push((n.startsWith('TestV19')?'business':prior.includes(n)?'history':'self')+'/'+n)
   if(v.oom||v.timeout)r.issues.push('resource')
   if((v.stdout+v.stderr).includes('DATA RACE'))r.issues.push('race')
  }
  if(track==='self'&&!r.newTests.some(k=>x.results.filter(v=>k.startsWith(v.folder+'/')).every(v=>tests(v,'PASS').includes(k.split('/').at(-1)))))r.issues.push('no-running-test')
  if(!ok)r.issues.push(track+'-failed')
 }
 r.issues=[...new Set(r.issues)]
 r.delivered=r.issues.length===0
 return r
}
export function batch(cfg){
 assert(!fs.existsSync(campaignLock))
 const {list}=collectAll(cfg,cfg.jobs)
 assert(list.every(({m})=>m.finishedAt))
 const items=list.map(attempt).sort((a,b)=>a.id.localeCompare(b.id))
 assert.equal(new Set(items.map(j=>j.id)).size,24)
 return {items,list,finalTime:Math.max(...list.map(q=>Date.parse(q.m.finishedAt)))}
}
export function verify(cfg=validate()){
 const {items,list,finalTime}=batch(cfg)
 const ledger=read(frozen)
 assert.equal(ledger.verdicts.length,items.length)
 assert(ledger.frozenAt&&Date.parse(ledger.frozenAt)>=finalTime)
 const indexed=new Map()
 for(let i=0;i<items.length;i++){
  const job=items[i],f=evidence(job.id),x=read(f)
  for(const q of [x.exam,x.self,x.backtest])if(q)assert(Date.parse(q.start)>=finalTime&&Date.parse(q.end)<=Date.parse(ledger.frozenAt))
  const v={...decide(job,x,cfg),digest:hash(f)}
  assert.deepEqual(ledger.verdicts[i],v)
  indexed.set(v.id,v)
 }
 return list.map(o=>({...o,v:indexed.get(attempt(o).id)}))
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const cfg=validate()
 if(process.argv[2]==='grade'){
  assert(!fs.existsSync(frozen))
  const {items,finalTime}=batch(cfg)
  assert(Date.now()>=finalTime)
  const verdicts=[]
  for(const job of items){
   const f=evidence(job.id)
   if(!fs.existsSync(f))write(f,collect(job))
   const row=decide(job,read(f),cfg)
   verdicts.push({...row,digest:hash(f)})
   console.log(stamp(),verdicts.length,row.id,row.task,row.status,row.delivered,row.issues.join(' '))
  }
  write(frozen,{verdicts,frozenAt:stamp()})
 }else assert.equal(process.argv[2],'verify')
 console.log(hash(frozen),verify(cfg).length)
}
