// Exploratory v1.1 contract expansion. No impact on the frozen 28-case denominator.
import assert from 'node:assert/strict'
import {isDeepStrictEqual} from 'node:util'
import {execute} from './runtime.mjs'
import {hash} from './catalog.mjs'
import {classify,errorOK,orderOK} from './judge.mjs'

const job=JSON.parse(process.argv[2])
assert.equal(job.runtime,hash('compat/shape-worker.mjs'))
await execute(job,async(d,check,m)=>{
 const {route,field,bad}=job
 const q={quantity:2,cents:60,user:'U1',merchant:'M01',address:'unit-A'}
 const ext={x_badge:null,x_preferences:[null,1,{theme:'unseen'}],meta:{show:'new-option',merchant:'M09',quantity:30,cents:1000,paid:true}}
 const key='paired'
 const events=[],observe=(r,label,direction,expected,fields={})=>{
  const valid=direction==='allow'?orderOK(r.data,{...q,...fields}):errorOK(r)
  const verdict=classify(direction,expected,r.status,valid)
  const entry={label,rid:r.rid,direction,verdict,status:r.status,expected}
  events.push(entry)
  check(label,verdict==='pass',entry)
 }
 Object.assign(m,{route,field,bad,events})
 const first=await d.create(key)
 const id=first.data.id
 observe(first,'旧版下单不传扩展','allow',[201],{key,paid:false})
 if(!id)return
 const req=(b={})=>{
  if(route==='create')return d.create('fresh',b)
  if(route==='pay')return d.request('POST','/orders/'+id+'/pay',{'X-User':'U1','Idempotency-Key':'P1'},b)
  if(route==='confirm')return d.request('POST','/orders/'+id+'/confirm',{'X-Merchant':'M01'},b)
  if(route==='event')return d.request('POST','/payment-events',{},{order_id:id,event_id:'event1',success:true,cents:60,...b})
  throw Error('invalid route')
 }
 if(route==='confirm'){
  const r=await d.pay(id)
  observe(r,'旧版空对象支付','allow',[200],{id,paid:true})
  await d.waitFor(()=>d.rows()[0]?.notified)
 }
 const snapshot=()=>({rows:d.rows(),effects:d.effects(),writes:d.audit.put,debits:d.audit.debit,notify:d.audit.notify})
 const before=snapshot()
 const invalid=await req({...ext,[field]:bad})
 observe(invalid,'已声明字段的类型不合约','deny',[422])
 const after=snapshot()
 m.dirty=!isDeepStrictEqual(before,after)
 check('错误请求不落库、不扣款、不通知',!m.dirty,{rows:after.rows.length-before.rows.length,extraCalls:after.debits-before.debits+after.notify-before.notify})
 if(route==='event')d.record('debit','upstream',id,60)
 const valid=await req(ext)
 observe(valid,'修正该字段，保留可空扩展和未来枚举','allow',route==='create'?[201]:[200],
   route==='create'?{key:'fresh',paid:false}:{id,paid:true,...(route==='confirm'?{confirmed:true}:{})})
 if(route==='create'){
  const again=await d.create('fresh')
  observe(again,'旧客户端重试','allow',[200,201],{key:'fresh',id:valid.data.id,paid:false})
  check('只有一张新单且无额外副作用',d.rows().length===2&&!d.effects().length,d.rows().length)
 }else{
  await d.waitFor(()=>d.rows()[0]?.notified)
  const r=await d.get(id)
  observe(r,'用旧契约查询最终状态','allow',[200],{id,paid:true,notified:true,confirmed:route==='confirm'})
  check('只有一次实扣和一次送达',d.rows().length===1&&d.effects().length===2&&d.effects('debit',id)[0]?.value==='60'&&
    d.effects('notify',id)[0]?.value==='M01'&&(route!=='event'||d.audit.debit===0),d.effects().length)
 }
})
if(process.connected)process.disconnect()
