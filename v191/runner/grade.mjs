import fs from 'node:fs'
import {join}from'node:path'
import assert from 'node:assert/strict'
import {spawn}from 'node:child_process'
import {read,digest,hash,stamp,write,main,source}from './lib.mjs'
import {validate,taskInput}from './plan.mjs'
import {attempt,grade}from './judge.mjs'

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
  return m
 })
 for(const m of rows)assert(rows.filter(o=>o.startedAt<=m.startedAt&&m.startedAt<o.endedAt).length<=ctx.plan.policy.lanes)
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
 assert.equal(rows.length,ledger.results.length)
 const last=Math.max(...rows.map(m=>Date.parse(m.sealedAt)))
 return rows.map(m=>{
  const v=ledger.results.find(x=>x.id===m.anonymous)
  assert.deepEqual(v,item(path,ctx,m,true))
  const record=read(join(path,'evidence',v.id+'.json.gz'))
  assert(Date.parse(record.started)>=last&&Date.parse(record.finished)<=Date.parse(ledger.sealedAt))
  return {v,m}
 })
}
if(main(import.meta)){
 const [path,mode,index]=process.argv.slice(2)
 assert(path&&!fs.existsSync(join(path,'live.lock')))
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
     const child=spawn(process.execPath,[join(source,'runner/grade.mjs'),path,'worker',String(i)],{stdio:'inherit'})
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
  write(ledger,{plan:digest(ctx.plan),sealedAt:stamp(),results})
 }else assert.equal(mode,'verify')
 if(mode!=='worker')console.log('verified',checked(path).length,hash(ledger))
}
