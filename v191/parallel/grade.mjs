import fs from 'node:fs'
import {join}from'node:path'
import assert from 'node:assert/strict'
import {spawn}from 'node:child_process'
import {read,digest,hash,stamp,write,main,source}from '../runner/lib.mjs'
import {taskInput}from '../runner/plan.mjs'
import {validate}from './context.mjs'
import {attempt,grade}from '../runner/judge.mjs'

export function schedule(path,ctx){
 const stages=[{starts:ctx.plan.created,limit:ctx.plan.policy.lanes}]
 for(const cap of [6,9]){
  const marker=join(path,'schedule-'+cap+'.json')
  if(!fs.existsSync(marker))break
  const change=read(marker)
  assert.equal(change.limit,cap)
  assert.equal(change.plan,digest(ctx.plan))
  assert.equal(change.program,hash(join(source,'parallel/expand.mjs')))
  assert(Date.parse(change.starts)>Date.parse(stages.at(-1).starts))
  stages.push(change)
 }
 return stages
}
export function phase(stages,m){
 const at=t=>stages.filter(step=>step.starts<=t).at(-1).limit
 const a=at(m.startedAt),b=at(m.endedAt)
 return a===b?String(a):a+'→'+b
}
export function collected(path,ctx){
 const seen=new Set(),sessions=new Set()
 const rows=ctx.plan.jobs.map(job=>{
  const dir=join(path,'submissions',job.id)
  const m=read(join(dir,'attempt.json'))
  assert.deepEqual(m.job,job)
  assert.equal(m.plan,digest(ctx.plan))
  assert.equal(hash(join(dir,'events.jsonl')),m.eventsHash)
  assert.equal(digest(read(join(dir,'patch','receipt.json'))),m.receipt)
  assert(m.sealedAt&&m.status===attempt(m))
  assert.match(m.anonymous,/^[a-z0-9-]{36}$/)
  assert(!seen.has(m.anonymous)&&!seen.has(m.workspaceHash))
  assert(Date.parse(m.startedAt)>=Date.parse(ctx.plan.created)&&Date.parse(m.sealedAt)>=Date.parse(m.endedAt))
  seen.add(m.anonymous);seen.add(m.workspaceHash)
  if(m.sessionHash){assert(!sessions.has(m.sessionHash));sessions.add(m.sessionHash)}
  if(m.status==='ready')assert(m.sessionHash)
  const events=fs.readFileSync(join(dir,'events.jsonl'),'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)
  assert.equal(events.length,m.events)
  if(m.status==='ready')assert(events.some(e=>ctx.plan.provider==='codex'?e.type==='turn.completed':e.type==='result'&&e.verdict==='SUCCESS'))
  return m
 })
 const limits=schedule(path,ctx)
 for(const step of limits.slice(1)){
  const actual=rows.filter(m=>m.startedAt<step.starts).map(m=>m.job.id).sort()
  assert.deepEqual(actual,step.existing)
 }
 for(const m of rows){
  const limit=limits.filter(step=>step.starts<=m.startedAt).at(-1).limit
  assert(rows.filter(o=>o.startedAt<=m.startedAt&&m.startedAt<o.endedAt).length<=limit)
 }
 return rows
}
export function item(path,ctx,row,verify){
 const id=row.anonymous,task=row.job.task,out=join(path,'evidence',id+'.json.gz')
 const v=grade(taskInput(ctx,task),join(path,'submissions',row.job.id,'patch'),out,row.status,verify)
 return {id,task,...v}
}
export function checked(path){
 const ctx=validate(path),rows=collected(path,ctx),ledger=read(join(path,'anonymous.json'))
 assert.equal(ledger.plan,digest(ctx.plan))
 assert.deepEqual(ledger.limits,schedule(path,ctx))
 assert.equal(rows.length,ledger.results.length)
 const last=Math.max(...rows.map(m=>Date.parse(m.sealedAt)))
 const mark=join(path,'stream.json')
 const stream=fs.existsSync(mark)?read(mark):null
 if(stream)assert.equal(stream.plan,digest(ctx.plan))
 return rows.map(m=>{
  const v=ledger.results.find(x=>x.id===m.anonymous)
  assert.deepEqual(v,item(path,ctx,m,true))
  const record=read(join(path,'evidence',v.id+'.json.gz'))
  const earliest=stream?Math.max(Date.parse(stream.starts),Date.parse(m.sealedAt)):last
  assert(Date.parse(record.started)>=earliest&&Date.parse(record.finished)<=Date.parse(ledger.sealedAt))
  if(stream)assert.deepEqual(v,read(join(path,'progress',v.id+'.json')))
  return {v,m}
 })
}
if(main(import.meta)){
 const [path,mode,index]=process.argv.slice(2)
 assert(path&&['live.lock','extra-6.lock','extra-9.lock','verifier.lock'].every(k=>!fs.existsSync(join(path,k))))
 const ctx=validate(path)
 const rows=collected(path,ctx).sort((a,b)=>a.anonymous.localeCompare(b.anonymous))
 const ledger=join(path,'anonymous.json')
 if(mode==='worker'){
  const r=rows[Number(index)]
  assert(!fs.existsSync(ledger))
  const out=join(path,'evidence',r.anonymous+'.json.gz')
  item(path,ctx,r,fs.existsSync(out))
 }else if(mode==='grade'){
  assert(!fs.existsSync(ledger))
  const queue=rows.map((_,i)=>i)
  let done=0,failed=false
  async function lane(){
   while(queue.length&&!failed){
    const i=queue.shift()
    const code=await new Promise(resolve=>{
     const child=spawn(process.execPath,[join(source,'parallel/grade.mjs'),path,'worker',String(i)],{stdio:'inherit'})
     child.once('error',()=>resolve(-1))
     child.once('close',resolve)
    })
    if(code!==0)failed=true
    else console.log(stamp(),'checked',++done,rows[i].anonymous)
   }
  }
  await Promise.all(Array.from({length:ctx.plan.policy.lanes},lane))
  assert(!failed,'check infrastructure, resume grading on the same sealed submissions')
  const results=rows.map(r=>item(path,ctx,r,true))
  write(ledger,{plan:digest(ctx.plan),limits:schedule(path,ctx),sealedAt:stamp(),results})
 }else assert.equal(mode,'verify')
 if(mode!=='worker')console.log('verified',checked(path).length,hash(ledger))
}
