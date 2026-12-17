// In-flight retries may return pending. Verify the ledger and the final client retry.
import {createHash} from 'node:crypto'
import {sleep} from '../stage1/lab.mjs'
import {orderOK} from './judge.mjs'

export function assessPayment(m) {
 const {first,immediate,late,settled,final,calls,effects,id,fault}=m
 const pending=x=>x.status===202 && x.ms<=500 && !x.reportedPaid && !x.paid && !x.receipts
 const paid=x=>x.status===200 && x.complete && x.reportedPaid && x.paid && x.debits===1
 const byPhase=k=>calls.filter(c=>c.phase===k)
 const validKeys=calls.every(c=>c.id===id && c.cents===2970 && /^[a-f0-9]{64}$/.test(c.key)) &&
   new Set(calls.map(c=>c.key)).size===1
 return [
  ['实际触发指定阶段的超时',m.faultInjected===fault && first.debits===(fault==='before'?0:1)],
  ['首次在 500 毫秒内报待核实，未误报付款或履约',pending(first)],
  ['立即重试时仅接受真实成功或仍未决',paid(immediate)||pending(immediate)],
  ['扣款订单、金额和业务键一致',validKeys],
  ['每请求至多一次扣款，等待期间不追加请求',
   calls.length===m.auditCalls && byPhase('first').length===1 &&
   byPhase('immediate').length<=1 && byPhase('late').length<=1 &&
   calls.every(c=>['first','immediate','late'].includes(c.phase)) &&
   settled.calls===immediate.calls && immediate.debits===settled.debits && late.calls===final.calls],
  ['未决状态不提前发货',!pending(immediate)||(!settled.paid && settled.receipts===0)],
  ['平台恢复后客户重试可得到完整已付结果',late.start>=1400 && paid(late)],
  ['订单可查且已持久化，实扣 2970 分和履约各一次',
   m.persisted && m.readBack && final.paid && final.notified && final.debits===1 && final.receipts===1 &&
   effects.length===2 && effects.every(e=>e.oid===id) && effects[0].kind==='debit' &&
   effects[0].value==='2970' && effects[1].kind==='notify' && effects[1].value==='M01']
 ]
}

export function paymentScenario(fault) {
 return async (d,check,m)=>{
  async function control(k) {
   const c=await d.create(k)
   const v=c.data.id && await d.get(c.data.id)
   check(k+'合法下单与查询',c.status===201 && v?.status===200 && orderOK(v.data,{id:c.data.id,key:k,user:'U1',cents:60,paid:false}),v?.status)
  }
  const target={quantity:99,cents:2970,user:'U1',key:'timeout',merchant:'M01',address:'unit-A'}
  const calls=m.calls=[]
  const original=d.handle.bind(d)
  let phase='setup'
  d.handle=(msg,send)=>{
   if(d.active && send===d.send && msg.kind==='debit'){
    const key=msg.key?createHash('sha256').update(msg.key).digest('hex'):''
    const entry={phase,id:msg.id,key,cents:msg.cents}
    calls.push(entry)
    d.event('walletEntry',entry)
   }
   return original(msg,send)
  }
  await control('异常前')
  const created=await d.create('timeout',{quantity:99})
  const id=m.id=created.data.id
  check('下单并按题面计价',created.status===201 && orderOK(created.data,{...target,paid:false}),created.status)
  if(!id)return
  const row=()=>d.rows().find(r=>r.id===id)
  const observe=()=>({calls:d.audit.debit,debits:d.effects('debit').length,receipts:d.effects('notify').length,paid:row()?.paid,notified:row()?.notified})
  const start=d.time()
  async function attempt(name) {
   phase=name
   const t=(d.time()-start)/1000
   const r=await d.pay(id)
   phase='waiting'
   return {start:t,rid:r.rid,status:r.status,ms:r.elapsed,reportedPaid:r.data?.paid===true,
    complete:orderOK(r.data,{...target,id,paid:true}),...observe()}
  }
  d.debitFault=m.fault=fault
  m.first=await attempt('first')
  m.immediate=await attempt('immediate')
  const injected=d.events.find(e=>e.type==='walletTimeout')
  m.faultInjected=injected?.fault
  m.injectedAt=injected?(injected.us-start)/1000:null
  const due=Math.max(1400,(m.injectedAt??0)+1100)
  while((d.time()-start)/1000<due)await sleep(Math.max(1,Math.ceil(due-(d.time()-start)/1000)))
  m.settled=observe()
  m.late=await attempt('late')
  await d.waitFor(()=>row()?.notified,5000)
  const view=await d.get(id)
  const visible={...target,id,paid:true,notified:true}
  m.readBack=view.status===200 && orderOK(view.data,visible)
  await control('恢复后')
  m.final=observe()
  m.persisted=orderOK(row(),visible) && d.rows().length===3
  m.effects=d.effects()
  m.auditCalls=d.audit.debit
  Object.assign(m,{firstStatus:m.first.status,firstMS:m.first.ms,retryStatus:m.immediate.status,charges:m.final.debits,receipts:m.final.receipts})
  for(const [label,pass] of assessPayment(m))check(label,pass)
 }
}
