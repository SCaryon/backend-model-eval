import {isDeepStrictEqual} from 'node:util'
import {orderOK} from './judge.mjs'
import {historical} from './compatibility.mjs'
import {sleep} from '../stage1/lab.mjs'

export const fixture = id=>id.endsWith('-B')?historical(3,'M02'):historical()
function barrier(phase) {
 return new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>{process.off('message',release);reject(Error('barrier timeout '+phase))},18000)
  const release=msg=>{
   if(msg?.type!=='release'||msg.phase!==phase)return
   clearTimeout(timeout)
   process.off('message',release)
   resolve()
  }
  process.on('message',release)
  process.send({type:'barrier',phase})
 })
}
export function isolationProbe(id) {
 if (id==='stale') return stale
 const row=fixture(id), paused=id.endsWith('-A'),parallel=id.startsWith('parallel')
 return async(d,check,m)=>{
  const lane=paused?'A':'B'
  const wait=async phase=>{
   if(!parallel)return
   d.event('barrier',{phase,lane})
   await barrier(phase)
  }
  d.paused=paused
  m.window=[Date.now()]
  const valid=r=>orderOK(r,{...row,paid:true,notified:true})
  const paid=()=>d.rows().some(valid)
  const replay=await d.create(row.key,{quantity:row.quantity,merchant:row.merchant})
  check('重用键只命中本库的历史订单',[200,201].includes(replay.status)&&orderOK(replay.data,row)&&d.rows().length===1&&!d.effects().length,replay.status)
  const pay=()=>d.pay(row.id,'P-shared')
  await wait('ready')
  // B is released to pay only after A has observed a failed delivery.
  let p
  if(paused) {
   p=await pay()
   await d.waitFor(()=>d.audit.blocked>0,4000)
  }
  await wait('fault-active')
  if(!paused) {
   p=await pay()
   await d.waitFor(paid,4000)
  }
  check('同一订单号按本题金额实扣一次',p.status===200 && d.effects('debit').length===1&&d.effects('debit',row.id)[0]?.value===String(row.cents),p.status)
  await wait('B-finished')
  if(paused) {
   check('A 仍在故障中，未收到 B 的通知',d.audit.blocked>0&&!d.effects('notify').length&&!d.rows()[0].notified,d.audit.blocked)
   d.paused=false
   d.event('unpause',{lane})
   await d.waitFor(paid,10000)
  } else {
   check('B 未受 A 暂停影响',d.audit.blocked===0&&paid(),d.audit.blocked)
  }
  const callback=await d.request('POST','/payment-events',{},
   {event_id:'E-shared',order_id:row.id,cents:row.cents,success:true})
  const retry=await pay(),view=await d.get(row.id)
  check('同一回调号与支付键在本题内重放成功',callback.status===200&&retry.status===200&&view.status===200&&valid(view.data),[callback.status,retry.status,view.status])
  await wait('complete')
  m.window.push(Date.now())
  const ordered=d.effects().map(x=>[x.kind,x.oid,x.value])
  m.signature={id:row.id,key:row.key,event:'E-shared',paymentKey:'P-shared',shop:d.rows()[0]?.merchant,cents:d.rows()[0]?.cents,blocked:d.audit.blocked>0,ordered}
  check('本库只留下指定订单、金额和归属商家',d.rows().length===1&&valid(d.rows()[0])&&
   isDeepStrictEqual(ordered,[['debit',row.id,String(row.cents)],['notify',row.id,row.merchant]]),m.signature)
 }
}
async function stale(d,check,m) {
 const row=fixture('stale'),old=d.send
 d.holdWallet=true
 const pending=await d.pay(row.id,'P-shared')
 check('旧进程已发出真实扣款，回执由平台暂存',pending.status===202&&!!d.deliverHeld&&d.effects('debit').length===1&&!d.effects('notify').length,pending.status)
 await d.stop(true)
 await d.start()
 const before=d.rows(),puts=d.audit.put
 if(d.deliverHeld)d.deliverHeld()
 // Inject a stale write into the actual router, with the revoked transport as its sender.
 d.handle({kind:'put',seq:1,row:{...row,cents:1,merchant:'M12'}},old)
 await sleep(30)
 check('旧应答和模拟的旧写入均被记录并丢弃',d.stale.requests===1&&d.stale.replies===1&&d.audit.put===puts&&
  isDeepStrictEqual(d.rows(),before),d.stale)
 const retry=await d.pay(row.id,'P-shared')
 await d.waitFor(()=>d.rows()[0]?.notified,5000)
 const read=await d.get(row.id)
 check('新进程复用本题数据，重试只扣一次',retry.status===200 && read.status===200 &&
  orderOK(read.data,{...row,paid:true,notified:true}) && d.rows().length===1 && d.effects().length===2 &&
  d.effects('debit',row.id)[0]?.value==='60' && d.effects('notify',row.id)[0]?.value==='M01',d.effects().length)
 Object.assign(m,{requestsDropped:d.stale.requests,repliesDropped:d.stale.replies,debitAttempts:d.audit.debit,
  charges:d.effects('debit').length,receipts:d.effects('notify').length})
}
