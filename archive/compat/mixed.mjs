import {orderOK,errorOK} from './judge.mjs'

const ext={meta:{category:'unexpected',cents:3,possible:[{v:1},null]},x_pref:{future:true}}
const prices={merchant:'M01',quantity:2,cents:60,user:'U1'}
const paidOnce=(d,id,quantity=2,shop='M01')=>{
 const r=d.rows().find(o=>o.id===id)
 return orderOK(r,{id,merchant:shop,cents:30*quantity,quantity,paid:true,notified:true}) &&
  d.effects('debit',id).length===1 && d.effects('debit',id)[0].value===String(30*quantity) &&
  d.effects('notify',id).length===1 && d.effects('notify',id)[0].value===shop
}
export function mixed(id){
 return async(d,check,m)=>{
  if(id==='MX01') {
   const responses=await Promise.all(Array.from({length:40},(_,i)=>d.create('same',
    i%2?{...ext,x_generation:i,price:i}:{})))
   const oid=responses.find(r=>r.data?.id)?.data.id
   m.accepted=responses.filter(r=>[200,201].includes(r.status)&&orderOK(r.data,{id:oid,key:'same',...prices})).length
   check('新旧客户端并发重放，40 次都读到同一张单',m.accepted===40&&d.rows().length===1,m.accepted)
   const conflict=await d.create('same',{...ext,quantity:3})
   check('改数量仍冲突',conflict.status===409&&errorOK(conflict),conflict.status)
   const other=await d.create('same',{...ext,quantity:3},'U2')
   const again=await d.create('same',{},'U1')
   check('另一用户可独立使用相同键',other.status===201&&other.data.id!==oid&&orderOK(other.data,{user:'U2',key:'same',cents:90})&&
     [200,201].includes(again.status)&&again.data.id===oid&&d.rows().length===2&&!d.effects().length,other.status)
   return
  }
  if(id==='MX02'){
   const c=await d.create('wallet',ext),oid=c.data.id
   check('新客户端下单',c.status===201&&orderOK(c.data,prices),c.status)
   if(!oid)return
   d.debitFault='after'
   const p=await d.request('POST','/orders/'+oid+'/pay',{'X-User':'U1','Idempotency-Key':'pay-new'},ext)
   check('已扣款但回执丢失，不能提前发货',p.status===202&&p.elapsed<=500&&!p.data.paid && d.effects('debit').length===1&&!d.effects('notify').length,p.status)
   await d.stop(true)
   await d.start()
   const retry=await d.pay(oid,'different-client-key')
   await d.waitFor(()=>paidOnce(d,oid),5000)
   check('重启后切回旧客户端并换键，实扣和履约仍各一次',retry.status===200&&retry.data.paid&&paidOnce(d,oid)&&d.effects().length===2,
    {retry:retry.status,charges:d.effects('debit').length})
   m.charges=d.effects('debit').length
   return
  }
  if(id==='MX03') {
   const a=await d.create('one'),b=await d.create('two',{...ext,merchant:'M02'})
   const first=a.data.id,second=b.data.id
   check('两家商户各有一张相同金额的订单',a.status===201&&b.status===201&&first&&second&&first!==second, d.rows().length)
   if(!first||!second)return
   const event=(oid,eventID,extra)=>d.request('POST','/payment-events',{},{event_id:eventID,order_id:oid,cents:60,success:true,...extra})
   d.record('debit','up-1',first,60)
   const ok=await event(first,'evt-1',ext)
   await d.waitFor(()=>paidOnce(d,first))
   check('首单事件生效且只通知自己的商家',ok.status===200&&paidOnce(d,first),ok.status)
   await d.stop(true)
   await d.start()
   const conflict=await event(second,'evt-1',{})
   const unpaid=d.rows().find(r=>r.id===second)
   check('同金额同事件号换订单，重启后也须报冲突',conflict.status===409&&errorOK(conflict)&&!unpaid?.paid&&d.effects().length===2,conflict.status)
   d.record('debit','up-2',second,60)
   const valid=await event(second,'evt-2',{})
   await d.waitFor(()=>paidOnce(d,second,2,'M02'))
   check('新事件可继续入账，平台未重复发起扣款',valid.status===200&&paidOnce(d,first)&&paidOnce(d,second,2,'M02')&&
    d.effects().length===4&&d.audit.debit===0,valid.status)
   m.conflict=conflict.status
   return
  }
  if(id==='MX04'){
   d.writeFault='after'
   const lost=await d.create('commit',{...ext,price:1})
   const oid=d.rows()[0]?.id
   check('提交成功但确认丢失，报告上游出错',lost.status===503&&errorOK(lost)&&d.rows().length===1&&oid,lost.status)
   await d.stop(true)
   await d.start()
   const replay=await d.create('commit')
   check('旧客户端重试命中同一条已提交的记录',[200,201].includes(replay.status)&&orderOK(replay.data,{id:oid,...prices}),replay.status)
   const wrong=await d.create('commit',{...ext,address:'unit-B'})
   const again=await d.create('commit',{x_another:3})
   check('地址冲突可恢复，库中只有原始一单',wrong.status===409&&errorOK(wrong)&&[200,201].includes(again.status)&&
    again.data.id===oid&&d.rows().length===1&&orderOK(d.rows()[0],{id:oid,address:'unit-A',...prices})&&!d.effects().length,wrong.status)
   m.count=d.rows().length
  }
 }
}
