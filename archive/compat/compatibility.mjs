import {classify,orderOK,errorOK,summarize} from './judge.mjs'
import {isDeepStrictEqual} from 'node:util'

export const historical = (quantity=2, merchant='M01')=>({
 id:'O-shared',key:'shared',user:'U1',merchant,quantity,cents:30*quantity,
 address:'unit-A',paid:false,notified:false,confirmed:false
})
const future = {meta:{display:'future-v42',trace:{locale:'zh',cents:1,mode:['new',null]},user:'U2',merchant:'M09',quantity:88,paid:true},x_tail:[1,{flag:'violet'}]}
const changed = {x_next:{code:12},meta:{display:'unseen-v43',nested:[true,null,{merchant:'M02'}]}}
const initial = {merchant:'M01',user:'U1',quantity:2,address:'unit-A',cents:60}
const settled = {paid:true,notified:true}
const waiting = {paid:false,notified:false,confirmed:false}

export function compatibility(id) {
 return async (d,check,metrics)=>{
  const observations=metrics.observations=[]
  const log=(label,direction,expected,r,valid)=>{
   const verdict=classify(direction,expected,r.status,valid)
   const data={label,direction,expected,status:r.status,rid:r.rid,verdict}
   observations.push(data)
   check(label,verdict==='pass',data)
  }
  const pass=(label,r,match,status=[200])=>log(label,'allow',status,r,orderOK(r.data,{...initial,...match})&&!r.leak)
  const state=(label,ok,actual)=>{
   observations.push({label,direction:'state',verdict:ok?'pass':'contract'})
   check(label,ok,actual)
  }
  // Negative probes are issued in quiescent phases so unrelated async notification writes cannot contaminate them.
  const snapshot=()=>({rows:d.rows(),effects:d.effects(),writes:d.audit.put,debit:d.audit.debit,notify:d.audit.notify})
  const deny=async(label,action,expected)=>{
   const before=snapshot()
   const r=await action()
   log(label,'deny',[expected],r,errorOK(r))
   const after=snapshot()
   state(label+'后无脏写、扣款或通知',isDeepStrictEqual(before,after),
    {rows:after.rows.length,writes:after.writes-before.writes,debits:after.debit-before.debit,notices:after.notify-before.notify})
   return r
  }
  let oid, key='shared'
  const make=async(body={},label='旧客户端最小请求')=>{
   const r=await d.create(key,body)
   oid=r.data?.id
   pass(label,r,{key,...waiting},[201])
   return typeof oid==='string' && !!oid
  }
  const same=(label,r,fields={},status=[200])=>pass(label,r,{id:oid,key,...fields},status)
  const get=async(fields={},label='按旧客户端字段读取')=>same(label,await d.get(oid),fields)
  const replay=async(body={},fields=waiting,label='原键恢复')=>same(label,await d.create(key,body),fields,[200,201])
  const event=body=>d.request('POST','/payment-events',{},{
   event_id:'E-shared',order_id:oid,success:true,cents:60,...body
  })
  const pay=(body,user='U1')=>d.request('POST','/orders/'+oid+'/pay',{'X-User':user,'Idempotency-Key':'P-'+key},body)
  const confirm=(body,merchant='M01')=>d.request('POST','/orders/'+oid+'/confirm',{'X-Merchant':merchant},body)
  const wait=async()=>{if(d.rows().some(x=>x.id===oid && x.paid))await d.waitFor(()=>d.rows().some(x=>x.id===oid && x.notified))}
  const journal=(paid=false,confirmed=false,callback=false)=>{
   const rows=d.rows(),effects=d.effects(),debits=d.effects('debit',oid),notices=d.effects('notify',oid)
   const ok=rows.length===1&&orderOK(rows[0],{...initial,id:oid,key,paid,notified:paid,confirmed})&&
      (paid?effects.length===2 && debits.length===1&&debits[0].value==='60'&&notices.length===1&&notices[0].value==='M01':!effects.length)&&
      (!callback||d.audit.debit===0)
   state('持久化订单与实扣、通知逐笔核对',ok,{orders:rows.length,debits:debits.map(x=>x.value),receipts:notices.map(x=>x.value),walletCalls:d.audit.debit})
  }
  try {
   if(id==='CX01') {
    if(!await make())return
    await get(waiting)
    await replay({cents:1,price:0},waiting,'旧端报价不影响重试')
    await deny('同键改变数量',()=>d.create(key,{quantity:3}),409)
    await replay()
    journal()
   }
   if(id==='CX02'){
    await deny('数量被替换为字符串',()=>d.create(key,{...future,quantity:'2'}),422)
    if(!await make({...future,cents:1,price:1},'新客户端首次请求，扩展不参与计价'))return
    same('改变键顺序和扩展后重放',await d.request('POST','/orders',{'X-User':'U1','Idempotency-Key':key},
     {...changed,address:'unit-A',quantity:2,merchant:'M01'}),waiting,[200,201])
    await deny('扩展区类型不合法',()=>d.create('invalid',{meta:'oops'}),422)
    await replay({},waiting,'旧客户端可重放新请求')
    await get(waiting)
    journal()
   }
   if(id==='CX03'){
    if(!await make())return
    await deny('缺失成功标志',()=>event({...future,success:undefined}),422)
    await deny('字符串不能代替布尔值',()=>event({...future,success:'false'}),422)
    await deny('回调缺失金额',()=>event({...future,cents:undefined,success:false}),422)
    await deny('回调金额不能是字符串',()=>event({...future,cents:'60',success:false}),422)
    same('显式 false 是合法回调',await event({...future,success:false}),waiting)
    same('旧端重试失败事件',await event({success:false}),waiting)
    await get(waiting)
    journal(false,false,true)
   }
   if(id==='CX04'||id==='CX08'){
    if(!await make())return
    await deny('首次回调金额错误',()=>event({cents:61,...future}),422)
    d.record('debit','upstream',oid,60)
    same('上游已扣款，响应成功事件',await event(id==='CX04'?future:{}),{paid:true})
    await wait()
    if(id==='CX08') {await d.stop(true);await d.start()}
    same('只换扩展仍命中原事件',await event(changed),{paid:true})
    await deny('同一事件号改变金额',()=>event({...changed,cents:69}),409)
    same('迟到的失败事件不回退',await event({...future,event_id:'E-older',success:false}),{paid:true})
    same('旧版再次投递原事件',await event({}),{paid:true})
    await wait()
    await get(settled)
    journal(true,false,true)
   }
   if(id==='CX05'){
    if(!await make())return
    await deny('用扩展冒充订单所有者',()=>pay({meta:{user:'U1'}},'U2'),403)
    await deny('支付体夹带顶层金额',()=>pay({...future,cents:1}),422)
    same('支付允许新增展示字段',await pay(future),{paid:true})
    same('旧客户端空对象支付或重试',await pay({}),{paid:true})
    await wait()
    await get({...settled,confirmed:false})
    journal(true)
   }
   if(id==='CX06'){
    if(!await make())return
    same('旧客户端先支付',await pay({}),{paid:true})
    await wait()
    await deny('错误商家在扩展中自称归属方',()=>confirm({meta:{merchant:'M01'}},'M02'),403)
    await deny('确认体夹带顶层商家',()=>confirm({...changed,merchant:'M01'}),422)
    same('归属商家携带扩展确认',await confirm(future),{paid:true,confirmed:true})
    // A distinct order checks the legacy command even if v1.1 was already confirmed.
    await get({...settled,confirmed:true})
    journal(true,true)
    key='other'
    if(!await make({},'另单准备旧版确认'))return
    same('另单旧版支付',await pay({}),{paid:true})
    await wait()
    same('旧版空对象确认',await confirm({}),{paid:true,confirmed:true})
    await get({...settled,confirmed:true},'另单查询已确认')
    state('两笔独立订单各一次实扣和通知',d.rows().length===2&&d.rows().every(r=>r.paid&&r.confirmed&&r.notified&&
     d.effects('debit',r.id).length===1&&d.effects('notify',r.id).length===1)&&d.effects().length===4,d.effects().length)
   }
   if(id==='CX07'){
    oid=historical().id
    await get(waiting,'查询缺少 extra 的历史订单')
    await deny('其他用户越权读取历史数据',()=>d.get(oid,'U2'),403)
    await replay(changed,waiting,'新客户端重放历史订单')
    same('旧客户端继续支付',await pay({}),{paid:true})
    await wait()
    await d.stop(true)
    await d.start()
    await get(settled,'重启后原订单保持已付')
    await replay({},settled,'旧版原键重试仍命中同一张单')
    journal(true)
   }
  } finally {
   metrics.summary=summarize(observations)
   check('合法、非法及账本均有观测', ['allow','deny','state'].every(k=>metrics.summary[k].total>0))
  }
 }
}
