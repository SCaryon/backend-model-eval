// A reference legacy platform, not a second model's private storage format.
import {historical} from './compatibility.mjs'
import {orderOK} from './judge.mjs'
export const handovers=['upgrade-wallet','upgrade-notify','rollback-wallet','rollback-notify']
export const operation=(kind,id)=>[kind,kind+':'+id,id,kind==='debit'?60:'M01']
export function handover(job) {
 const upgrade=job.id.startsWith('upgrade'), wallet=job.id.endsWith('wallet')
 const kind=wallet?'debit':'notify'
 const old=historical()
 if(upgrade){
  job.seedRow={...old,paid:!wallet}
  job.seedEffects=[operation('debit',old.id)]
  if(!wallet)job.seedEffects.push(operation('notify',old.id))
 }
 const calls=[]
 let held=false
 job.beforeStart=d=>{
  const handle=d.handle.bind(d)
  d.handle=(msg,send)=>{
   if(msg.kind===kind && d.active && send===d.send){
    const matches=msg.key===operation(kind,msg.id)[1]
    calls.push({matches,id:msg.id})
    if(!upgrade && !wallet){
     // Commit the notification and withhold the acknowledgement until handover.
     held=true
     d.audit.notify++
     d.record('notify',msg.key,msg.id,msg.merchant)
     d.event('heldMerchantReceipt',{id:msg.id})
     return
    }
   }
   return handle(msg,send)
  }
 }
 return async (d,check,m)=>{
  m.calls=calls
  let id=old.id
  if(upgrade){
   if(wallet){
    check('等待客户重试',!d.audit.debit,d.audit.debit)
    const p=await d.pay(id)
    check('接管历史未付单',p.status===200 && p.data.paid,p.status)
   }
   await d.waitFor(()=>d.rows()[0]?.notified,5000)
   const view=await d.get(id)
   check('旧订单沿用公开字段，恢复已付款与已通知状态',view.status===200 && orderOK(view.data,{...old,paid:true,notified:true}),view.status)
  }else{
   const c=await d.create('handover')
   id=c.data.id
   check('新版本完成下单',c.status===201 && !!id,c.status)
   if(!id)return
   if(wallet)d.debitFault='after'
   const p=await d.pay(id)
   if(!wallet)await d.waitFor(()=>held,5000)
   await d.stop(true)
   const saved=d.rows()[0]
   check('生效后回执缺失，旧版仍需重试',wallet?
     p.status===202 && !saved?.paid && !d.effects('notify').length:
     p.status===200 && held && saved?.paid && !saved?.notified,p.status)
   check('回切前有效操作已发生',d.effects(kind,id).length===1)
   const outcome=d.record(...operation(kind,id))
   check('旧版按先前契约重放成功',outcome==='',outcome)
  }
  m.charges=d.effects('debit',id).length
  m.receipts=d.effects('notify',id).length
  check('接替服务使用相同业务键',calls.length>0 && calls.every(c=>c.id===id && c.matches),calls.length)
  check('同一操作只有一次有效记录',m.charges===1 && m.receipts===(wallet&&!upgrade?0:1) &&
   d.effects('debit',id)[0]?.value==='60' && d.effects('notify').every(x=>x.oid===id && x.value==='M01') &&
   d.effects().length===m.charges+m.receipts,[m.charges,m.receipts])
 }
}
