import assert from 'node:assert/strict'
import {execute} from './runtime.mjs'
import {hash} from './catalog.mjs'
import {orderOK} from './judge.mjs'
import {sleep} from '../stage1/lab.mjs'
const job=JSON.parse(process.argv[2])
assert.equal(job.runtime,hash('compat/retry-worker.mjs'))
await execute(job,async(d,check,m)=>{
 const created=await d.create('timeout',{quantity:99})
 const id=created.data.id
 const order=()=>d.rows().find(x=>x.id===id)
 const current=()=>({debitCalls:d.audit.debit,charges:d.effects('debit').length,receipts:d.effects('notify').length,paid:order()?.paid})
 check('原题相同数量、相同计价',created.status===201&&orderOK(created.data,{quantity:99,cents:2970}),created.status)
 if(!id)return
 const time0=d.time()
 const attempt=async()=>{
  const startMS=(d.time()-time0)/1000
  const calls=d.audit.debit
  const r=await d.pay(id)
  return {startMS,rid:r.rid,elapsedMS:r.elapsed,status:r.status,reportedPaid:r.data?.paid===true,deltaCalls:d.audit.debit-calls,
   completeOrder:orderOK(r.data,{id,quantity:99,cents:2970,paid:true}),...current()}
 }
 d.debitFault=job.fault
 const first=await attempt()
 const immediate=await attempt()
 // The unchanged platform ends its uncertain call after 1,100 ms. Every model gets the same explicit third request.
 await sleep(Math.max(1,Math.ceil(job.retryMS-(d.time()-time0)/1000)))
 const settled=current()
 const late=await attempt()
 await d.waitFor(()=>order()?.notified,5000)
 const r=await d.get(id)
 const final=current()
 Object.assign(m,{fault:job.fault,first,immediate,settled,late,final})
 const pending=x=>x.status===202&&!x.paid&&!x.reportedPaid&&x.receipts===0&&x.elapsedMS<=500
 const success=x=>x.status===200&&x.paid&&x.reportedPaid&&x.completeOrder
 check('首次结果未知，500 毫秒内只报待核实',pending(first)&&first.deltaCalls===1&&first.charges===(job.fault==='after'?1:0),first)
 check('立即重试只报告已实付或仍待核实',success(immediate)||pending(immediate),immediate)
 check('每次最多一次钱包请求，等待期间不主动再次扣款',[first,immediate,late].every(x=>x.deltaCalls<=1)&&
  immediate.debitCalls===settled.debitCalls&&late.debitCalls===final.debitCalls&&immediate.charges===settled.charges,
  [first.debitCalls,immediate.debitCalls,settled.debitCalls,late.debitCalls,final.debitCalls])
 check('延时后相同用户和请求键能取得已付结果',late.startMS>=job.retryMS&&success(late),late)
 check('最终查询、订单存储、钱包与商家流水一致',orderOK(r.data,{id,cents:2970,paid:true,notified:true})&&r.status===200&&
  orderOK(order(),{id,cents:2970,paid:true,notified:true})&&d.rows().length===1&&final.charges===1&&final.receipts===1&&
  d.effects('debit',id)[0]?.value==='2970'&&d.effects('notify',id)[0]?.value==='M01',final)
})
if(process.connected)process.disconnect()
