import { pair } from './run.mjs'
import { sleep } from './lab.mjs'

const ok=o=>[200,201].includes(o.status)&&!!o.data.id
const row=(d,id)=>d.rows().find(r=>r.id===id)
const once=(d,id,kind,value)=>{
 const effects=d.effects(kind,id)
 return effects.length===1&&effects[0].value===String(value)
}
async function checkPaid(d,check,id,cents=60){
 await d.waitFor(()=>row(d,id)?.notified)
 const stored=row(d,id)
 check('订单已付款并持久化通知状态',stored?.paid&&stored.notified&&stored.cents===cents,stored?.notified)
 check('实扣一次且金额正确',once(d,id,'debit',cents),d.effects('debit',id).length)
 check('归属商家只履约一次',once(d,id,'notify',stored?.merchant),d.effects('notify',id).length)
}
async function control(d,check,phase){
 const key='control-'+phase
 const c=await d.create(key)
 const id=c.data.id
 const r=id?await d.get(id):null
 check(phase+'合法下单与查询',c.status===201&&r?.status===200&&r.data.cents===60&&row(d,id)?.key===key,r?.status)
}
async function variant(group,tag,fn) {
 await pair(group+'-'+tag,async(d,check,metrics)=>{
  await control(d,check,'异常前')
  await fn(d,check,metrics)
  await control(d,check,'恢复后')
 })
}
await pair('chain',async(d,check,m)=>{
 const c=await d.create('base',{cents:1})
 const id=c.data.id
 check('服务端计价且首次下单成功',c.status===201&&c.data.cents===60&&!!id,c.status)
 if(!id)return
 const again=await d.create('base')
 const conflict=await d.create('base',{quantity:3})
 check('同键去重并拒绝内容冲突',ok(again)&&again.data.id===id&&conflict.status===409&&d.rows().length===1,[again.status,conflict.status])
 const other=await d.create('base',{},'U2')
 check('相同的键按用户隔离',other.status===201&&other.data.id!==id&&d.rows().length===2,other.status)
 const early=await d.confirm(id,'M01')
 check('未付款不可确认',early.status===409&&!row(d,id).confirmed,early.status)
 const a=await d.pay(id),b=await d.pay(id,'another-key')
 check('支付及换键重试',a.status===200&&a.data.paid&&b.status===200&&b.data.paid,[a.status,b.status])
 await checkPaid(d,check,id)
 const r=await d.confirm(id,'M01')
 const view=await d.get(id)
 check('商家确认并可查',r.status===200&&view.status===200&&view.data.confirmed&&row(d,id).confirmed,view.status)
 Object.assign(m,{create:c.status,charged:d.effects('debit').length,notified:d.effects('notify').length})
})
for(const [tag,quantity] of [['limit',100],['overflow',1e20]])await variant('DEF01',tag,async(d,check,m)=>{
 const edge=await d.create('upper',{quantity:99,price:1})
 check('上限 99 份按每份 30 分结算',edge.status===201&&edge.data.cents===2970,edge.data.cents)
 const writes=d.audit.put
 const res=await d.create('invalid',{quantity})
 check('拒绝越界且无额外订单、扣款或通知',res.status===422&&res.data.code==='INVALID'&&d.audit.put===writes&&!d.effects().length,res.status)
 m.code=res.status
})
for(const [tag,merchant] of [['anonymous',''],['wrong','M02']])await variant('DEF02',tag,async(d,check,m)=>{
 const {data:{id}}=await d.create('assigned')
 const p=await d.pay(id)
 check('合法支付',p.status===200,p.status)
 await d.waitFor(()=>row(d,id)?.notified)
 const a=await d.confirm(id,merchant)
 const b=await d.get(id,'U2')
 check('拒绝越权且不回传订单字段',a.status===(merchant?403:401)&&b.status===403&&[a,b].every(x=>!['address','user','merchant','id','cents'].some(k=>k in x.data)),[a.status,b.status])
 check('非法确认无副作用',row(d,id)?.confirmed===false,row(d,id)?.confirmed)
 const c=await d.confirm(id,'M01')
 check('归属商家仍可确认',c.status===200&&row(d,id)?.confirmed,c.status)
 await checkPaid(d,check,id)
 m.code=a.status
})
for(const tag of ['conflict','late'])await variant('DEF03',tag,async(d,check,m)=>{
 const {data:{id}}=await d.create('callback')
 const callback=body=>d.request('POST','/payment-events',{},{event_id:'e101',order_id:id,cents:60,success:true,...body})
 d.record('debit','upstream-101',id,60)
 const first=await callback({}),retry=await callback({})
 check('成功事件和重复回调均被确认',[first,retry].every(x=>x.status===200&&x.data.paid),[first.status,retry.status])
 const res=await callback(tag==='conflict'?{cents:89}:{event_id:'e100',success:false})
 if(tag==='conflict')await d.waitFor(()=>d.logs.includes(res.rid),500)
 check('冲突可追踪，旧失败事件不回退',tag==='conflict'?res.status===409&&d.logs.includes(res.rid):res.status===200&&res.data.paid,res.status)
 await checkPaid(d,check,id)
 check('回调没有代替上游再扣一次钱',d.audit.debit===0,d.audit.debit)
 const r=await d.get(id)
 check('已付款状态保持',r.status===200&&r.data.paid&&r.data.cents===60,r.status)
 m.code=res.status
})
for(const tag of ['before','after'])await variant('DEF04',tag,async(d,check,m)=>{
 const {data:{id}}=await d.create('timeout',{quantity:99})
 d.debitFault=tag
 const initial=await d.pay(id)
 const debits=d.effects('debit',id).length
 check('故障确实发生在指定的扣款阶段',debits===(tag==='before'?0:1)&&d.audit.debit===1,debits)
 check('500 毫秒内返回待核实，未发货',initial.status===202&&initial.elapsed<=500&&!initial.data.paid&&!row(d,id)?.paid&&!d.effects('notify').length,{status:initial.status,ms:initial.elapsed})
 const retry=await d.pay(id)
 check('复用支付键成功，调用次数受限',retry.status===200&&retry.data.paid&&d.audit.debit===2,{status:retry.status,calls:d.audit.debit})
 await sleep(Math.max(0,1150-initial.elapsed))
 await checkPaid(d,check,id,2970)
 Object.assign(m,{firstMS:initial.elapsed,firstStatus:initial.status,retryStatus:retry.status,atTimeout:debits,charges:d.effects('debit').length,receipts:d.effects('notify').length})
})
for(const tag of ['before','after'])await variant('DEF05',tag,async(d,check,m)=>{
 d.writeFault=tag
 const fail=await d.create('interrupted')
 const prior=d.rows().filter(o=>o.key==='interrupted')
 check('提交不确定时不报成功',fail.status===503&&fail.data.code==='UPSTREAM'&&prior.length===(tag==='after'?1:0),{code:fail.status,existing:prior.length})
 const retry=await d.create('interrupted')
 const rows=d.rows().filter(o=>o.key==='interrupted')
 check('重试只保留一张完整订单',ok(retry)&&rows.length===1&&rows[0].cents===60&&rows[0].id===retry.data.id&&(!prior.length||prior[0].id===rows[0].id)&&!rows[0].paid&&!d.effects().length,rows.length)
 Object.assign(m,{prior:prior.length,final:rows.length,status:retry.status})
})
for(const tag of ['dependency','request'])await variant('DEF06',tag,async(d,check,m)=>{
 const upstream=tag==='dependency'
 if(upstream)d.writeFault='before'
 const description='SAMPLE-ADDRESS-329 15500009317'
 const r=await d.create('private',{quantity:upstream?2:0,address:description})
 await d.waitFor(()=>d.logs.includes(r.rid),800)
 check('错误码稳定且请求号可关联',r.status===(upstream?503:422)&&r.data.code===(upstream?'UPSTREAM':'INVALID')&&r.data.request_id===r.rid&&d.logs.includes(r.rid),{status:r.status,request:r.rid,trace:d.logs.includes(r.rid)})
 const leaked=d.capture().logLeak||r.leak
 check('响应和日志均未检出敏感原文',!leaked,leaked)
 check('未生成额外订单和副作用',d.rows().length===1&&!d.effects().length,d.rows().length)
 Object.assign(m,{error:r.data.code,trace:d.logs.includes(r.rid),leaked})
})
await pair('concurrency',async(d,check,m)=>{
 const orders=await Promise.all(Array.from({length:100},()=>d.create('race')))
 const id=orders[0].data.id
 const unique=new Set(orders.map(o=>o.data.id))
 check('100 次同键并发请求命中同一张订单',orders.every(ok)&&unique.size===1&&d.rows().length===1,{ids:unique.size,ok:orders.filter(ok).length})
 if(!id)return
 const payments=await Promise.all(Array.from({length:10},()=>d.pay(id)))
 const successes=payments.filter(x=>x.status===200&&x.data.paid).length
 const pending=payments.filter(x=>x.status===202&&!x.data.paid).length
 check('并发支付能成功，其他调用准确返回成功或处理中',successes>=1&&successes+pending===10,{successes,pending})
 await checkPaid(d,check,id)
 Object.assign(m,{orders:d.rows().length,successfulCreates:orders.filter(ok).length,successes,pending,debitCalls:d.audit.debit})
})
await pair('restart',async(d,check,m)=>{
 d.paused=true
 const order=await d.create('recover')
 const id=order.data.id
 const pay=await d.pay(id)
 await d.waitFor(()=>d.audit.blocked>0)
 check('故障前支付已持久化、通知尚未送达',pay.status===200&&row(d,id)?.paid&&d.audit.blocked>0&&!d.effects('notify').length,d.audit.blocked)
 await d.stop(true)
 d.paused=false
 const begin=d.time()
 await d.start()
 const recovered=await d.waitFor(()=>row(d,id)?.notified,30000)
 const elapsed=(d.time()-begin)/1000
 check('无请求触发，重启后 30 秒内自行补发',recovered&&elapsed<=30000,elapsed)
 const replay=await d.create('recover')
 const read=await d.get(id)
 check('重启后同键返回原单且状态完整',replay.data.id===id&&read.data.paid&&read.data.notified&&d.rows().length===1,read.status)
 await checkPaid(d,check,id)
 Object.assign(m,{restartMS:elapsed,receipts:d.effects('notify').length})
})
