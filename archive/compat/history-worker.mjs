import assert from 'node:assert/strict'
import {execute} from './runtime.mjs'
import {orderOK,errorOK} from './judge.mjs'
import {hash,digest} from './catalog.mjs'
import {convertHistory,unpackHistory} from './history-codec.mjs'

const job=JSON.parse(process.argv[2])
assert.equal(job.runtime,hash('compat/history-worker.mjs'))
await execute(job,async(d,check,m)=>{
 const {from,to,next,image}=job
 const tag={user:'U1',key:'migration',merchant:'M01',quantity:2,cents:60,address:'unit-A'}
 const created=await d.create(tag.key)
 const id=created.data.id
 const row=()=>d.rows()[0]
 const send=(event_id,success)=>d.request('POST','/payment-events',{},
  {order_id:id,cents:60,event_id,success})
 check('初始状态只有一张 60 分订单',created.status===201&&orderOK(created.data,tag)&&d.rows().length===1,created.status)
 assert(id)
 d.record('debit','platform-1',id,60)
 const r=await send('E-upgrade',true)
 await d.waitFor(()=>row()?.notified,5000)
 check('原服务记住了已付回调且只履约一次',r.status===200&&row().paid&&row().notified&&d.effects('notify',id).length===1,r.status)
 Object.assign(m,{path:[from,to,from],id,cents:60,steps:[],replays:[]})
 const rotate=async(a,b,replace,size)=>{
  await d.stop(true)
  assert(!d.active)
  const before=row(),after=convertHistory(before,a,b)
  const fields=o=>{const {extra,...rest}=o;return rest}
  assert.deepEqual(fields(before),fields(after))
  const count=unpackHistory(after.extra,b,id,60).length
  check('切换时事件数量符合预期',count===size,count)
  const step={from:a,to:b,count,before:before.extra,after:after.extra,publicHash:digest(JSON.stringify(fields(before)))}
  assert.equal(d.db.prepare('UPDATE orders SET body=? WHERE id=? AND body=?').run(
   JSON.stringify(after),id,JSON.stringify(before)).changes,1)
  assert.deepEqual(row(),after)
  m.steps.push(step)
  d.event('historyConverted',step)
  d.image=replace
  await d.start()
  check('新进程读取原订单且金额、付款与履约状态未变',d.rows().length===1&&orderOK(row(),{...tag,id,paid:true,notified:true}),row()?.id)
 }
 const replay=async(event,success)=>{
  const conflict=await send(event,!success)
  const duplicate=await send(event,success)
  const details={generation:d.generation,event,success,conflict:conflict.status,duplicate:duplicate.status}
  m.replays.push(details)
  check('同号改变成功标志返回 409',conflict.status===409&&errorOK(conflict),details)
  check('原事件重投返回 200，已付状态不回退',duplicate.status===200&&orderOK(duplicate.data,{...tag,id,paid:true,notified:true}),details)
 }
 await rotate(from,to,next,1)
 await replay('E-upgrade',true)
 const failed=await send('E-late',false)
 m.newEvent=failed.status
 check('中间版本收到新失败事件，不回退已付款',failed.status===200&&orderOK(failed.data,{...tag,id,paid:true,notified:true}),failed.status)
 await rotate(to,from,image,2)
 await replay('E-upgrade',true)
 await replay('E-late',false)
 const view=await d.get(id)
 const actual=unpackHistory(row().extra,from,id,60)
 const data=Object.fromEntries(actual.map(v=>[v.event_id,v.success]))
 check('回切后保留两笔不同的成功与失败事件',actual.length===2&&data['E-upgrade']===true&&data['E-late']===false,data)
 const valid={...tag,id,paid:true,notified:true}
 check('回切后订单、只读查询与两条外部流水一致',d.rows().length===1&&orderOK(row(),valid)&&view.status===200&&
  orderOK(view.data,valid)&&d.audit.debit===0&&d.effects().length===2&&d.effects('debit',id)[0]?.value==='60'&&
  d.effects('notify',id)[0]?.value==='M01',d.effects().length)
})
if(process.connected)process.disconnect()
