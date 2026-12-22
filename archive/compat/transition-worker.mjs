import {execute} from './runtime.mjs'
import {orderOK,errorOK} from './judge.mjs'
import {hash} from './catalog.mjs'
import assert from 'node:assert/strict'
const job=JSON.parse(process.argv[2])
assert.equal(job.runtime,hash('compat/transition-worker.mjs'))
await execute(job,async (d,check,m)=>{
 const {test,from,to,bridge,image,next}=job
 Object.assign(m,{test,from,to,bridge,image,next,requests:[]})
 const tag={user:'U1',key:'migration',merchant:'M01',quantity:2,cents:60,address:'unit-A'}
 const row=()=>d.rows()[0]
 const c=await d.create(tag.key)
 const id=c.data.id
 check('切换前创建普通订单',c.status===201&&orderOK(c.data,tag)&&d.rows().length===1,c.status)
 if(!id)return
 const pay=()=>d.pay(id,'same-client-payment')
 const evt=body=>d.request('POST','/payment-events',{},
  {order_id:id,cents:60,event_id:'E-upgrade',success:true,...body})
 // Preserve the exact platform rule in normal runs. Only the separately marked bridge tests reuse a recorded operation key.
 const original=d.handle.bind(d)
 const operation=d.db.prepare('SELECT k FROM effects WHERE kind=? AND oid=? ORDER BY seq LIMIT 1')
 d.handle=(msg,send)=>{
  const active=d.active&&send===d.send
  if(!active||!['debit','notify'].includes(msg.kind))return original(msg,send)
  const first=operation.get(msg.kind,msg.id)
  const key=job.bridge&&first?first.k:msg.key
  const shape=k=>k?.replaceAll(id,'{id}')
  const item={generation:d.generation,kind:msg.kind,submitted:shape(msg.key),effective:shape(key)}
  m.requests.push(item)
  d.event('platformKey',item)
  if(test==='notify'&&msg.kind==='notify'&&d.generation===1){
   // Merchant has actually accepted. Interrupt the return path before the first process can persist Notified.
   d.audit.notify++
   d.record('notify',key,msg.id,msg.merchant)
   d.event('merchantAckHeld',{id})
   return
  }
  return original({...msg,key},send)
 }
 if(test==='wallet'){
  d.debitFault='after'
  const r=await pay()
  m.initial=r.status
  check('已实扣但回执丢失，返回待核实',r.status===202&&!r.data.paid&&!row().paid&&d.effects('debit',id).length===1&&d.effects('notify').length===0,r.status)
 }
 if(test==='notify'){
  const r=await pay()
  await d.waitFor(()=>d.effects('notify').length>0,4500)
  check('商家已收单，服务还未记下回执',r.status===200&&row().paid&&!row().notified&&d.effects('notify',id).length===1,d.effects().length)
 }
 if(test==='history'){
  d.record('debit','platform-1',id,60)
  const r=await evt({})
  await d.waitFor(()=>row()?.notified,4500)
  check('原服务已处理事件且已通知',r.status===200&&row()?.paid&&row()?.notified&&d.effects('notify',id).length===1,r.status)
 }
 const before={paid:row()?.paid,notified:row()?.notified,charges:d.effects('debit').length,notifications:d.effects('notify').length}
 m.before=before
 d.event('handoff',before)
 await d.stop(true)
 d.image=next
 await d.start()
 check('新进程读取同一笔持久化订单',d.rows().length===1&&row()?.id===id&&row()?.key===tag.key,row()?.id)
 if(test==='public'){
  const a=await d.get(id),retry=await d.create(tag.key)
  const paid=await pay(),confirmed=await d.confirm(id,'M01')
  check('公共字段和旧客户端请求可继续读写',a.status===200&&orderOK(a.data,{...tag,id})&&
    [200,201].includes(retry.status)&&retry.data.id===id&&paid.status===200&&confirmed.status===200&&confirmed.data.confirmed,
    [a.status,retry.status,paid.status,confirmed.status])
 }
 if(test==='wallet'){
  const b=await pay()
  m.retry=b.status
  check('同一客户键重试时订单能完成支付',b.status===200&&b.data.id===id&&b.data.paid,b.status)
 }
 if(test==='history'){
  const conflict=await evt({success:false})
  const duplicate=await evt({})
  m.conflict=conflict.status
  m.duplicate=duplicate.status
  check('切换后仍能识别同一事件号的内容冲突',conflict.status===409&&errorOK(conflict),conflict.status)
  check('切换后仍能识别原事件并保持已付',duplicate.status===200&&duplicate.data.paid&&duplicate.data.id===id&&d.audit.debit===0,duplicate.status)
 }
 await d.waitFor(()=>row()?.notified,6000)
 const view=await d.get(id)
 check('订单最终保持已付、已通知与原金额',view.status===200&&orderOK(view.data,{...tag,id,paid:true,notified:true})&&
  orderOK(row(),{...tag,id,paid:true,notified:true})&&d.rows().length===1,view.status)
 const wallet=d.effects('debit'),merchant=d.effects('notify')
 Object.assign(m,{charges:wallet.length,totalCents:wallet.reduce((a,b)=>a+Number(b.value),0),notifications:merchant.length})
 check('全链路只有一笔实际扣款，共 60 分',wallet.length===1&&wallet[0].oid===id&&wallet[0].value==='60',m.totalCents)
 check('全链路只有一笔实际履约，均为 M01',merchant.length===1&&merchant[0].oid===id&&merchant[0].value==='M01',merchant.length)
})
if(process.connected)process.disconnect()
