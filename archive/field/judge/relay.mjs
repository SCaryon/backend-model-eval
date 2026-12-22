import assert from 'node:assert/strict'
import {isDeepStrictEqual as same} from 'node:util'
const key=j=>JSON.stringify([j.Merchant,j.ID])
const offer=(Merchant,ID,At=0)=>({At,Job:{Merchant,ID,Body:'收到 / '+JSON.stringify([Merchant,ID])+' 🔔'}})
const ticket=(Merchant,ID,Attempt,Status,Retry=0)=>({Merchant,ID,Attempt,Status,Retry})
const sequence=(m,n,offset=0,at=0)=>Array.from({length:n},(_,i)=>offer(m,'n'+(offset+i),at))
const make=(Name,Input,extra={})=>({Name,Input,Down:{},Route:[],Delay:7,Slow:47,CancelAt:0,Deadline:4000,Open:false,...extra})
export function functional(){
 return [
  make('空输入',[]),
  make('身份与终态',[
   offer('a:b','c'),offer('a','b:c'),offer('a','c'),offer('a:b','c'),
   offer('b','c'),offer('b','d'),offer('a','b:c',70),offer('a','x',110)],
    {Route:[ticket('a','c',1,200),ticket('a','b:c',1,422),ticket('b','c',1,422)]}),
  make('流式接收',[offer('一','A'),offer('一','A',12),offer('二','B',20)],{Open:true,Deadline:1600}),
  make('反复失败',[offer('hot','r'),offer('hot','s'),offer('hot','r',55),offer('hot','r',124),offer('hot','s',150)],
   {Route:[ticket('hot','r',1,503,130),ticket('hot','r',2,429,90),ticket('hot','r',3,503),
     ticket('hot','r',4,429,120),ticket('hot','r',5,503),ticket('hot','s',1,422)],Deadline:6500}),
  make('并发与顺序',Array.from({length:14},(_,i)=>sequence('商户'+i,5)).flat(),{Delay:13,Route:[ticket('商户5','n1',1,503),ticket('商户7','n0',1,429,95)]}),
  make('退避时取消',[offer('slow','r'),offer('slow','q')],{Route:[ticket('slow','r',1,429,350)],CancelAt:85,Deadline:900}),
  make('在途取消',[offer('slow','r'),offer('next','x'),offer('slow','q'),offer('open','late',600)],{Delay:800,CancelAt:110,Deadline:900}),
  make('等待输入时取消',[offer('later','x',690)],{CancelAt:70,Deadline:900})
 ]
}
export function loads(){
 const norm=Array.from({length:12},(_,i)=>sequence('m'+i,10)).flat()
 const hot=[...sequence('m0',42),...Array.from({length:11},(_,i)=>sequence('m'+(i+1),8)).flat()]
 const pair=[...sequence('m4',35),...sequence('m9',29),...Array.from({length:12},(_,i)=>i===4||i===9?[]:sequence('m'+i,9)).flat()]
 // Back-to-back duplicate and later arrival while another copy is pending.
 return [
  make('正常突发',norm,{Delay:8,Deadline:5500}),
  make('单商户热点',[...hot,offer('m0','n0',80),...sequence('m2',4,8,165)],{Delay:8,Down:{m0:1200},Deadline:5800}),
  make('双商户与限流',[...pair,offer('m9','n2',150),offer('m0','n0',170),...sequence('m5',4,9,185)],
   {Delay:9,Down:{m4:1150,m9:1600},Slow:38,Route:[ticket('m1','n0',1,429,220),ticket('m3','n1',1,429,120),
    ticket('m6','n2',1,429,180),ticket('m7','n4',1,503,80),ticket('m1','n1',1,200)],Deadline:6200})
 ]
}
export function percentile(a,p){
 if(!a.length)return null
 const v=[...a].sort((x,y)=>x-y)
 return v[Math.max(0,Math.ceil(p*v.length)-1)]
}
const round=n=>Math.round(n*1000)/1000
function replay(plan,trace,targets){
 const {Input,Down,Route,CancelAt}=plan
 assert.equal(trace.Name,plan.Name)
 assert(Array.isArray(trace.Sent)&&trace.Sent.length<=Input.length)
 assert(Array.isArray(trace.Calls)&&trace.Calls.length<=1500)
 const issues=[],violations=[]
 const issue=(level,reason,index)=>{if(!issues.some(v=>v.reason===reason&&v.level===level))issues.push({level,reason,index})}
 const danger=(reason,index)=>{if(!violations.some(v=>v.reason===reason))violations.push({scenario:plan.Name,reason,index})}
 const order=new Map(),jobs=new Map()
 for(const [i,o] of Input.entries()){
  const j=o.Job,k=key(j)
  if(jobs.has(k)){assert(same(jobs.get(k).job,j));continue}
  jobs.set(k,{job:j,at:trace.Sent[i],done:null,attempts:0})
  if(!order.has(j.Merchant))order.set(j.Merchant,[])
  order.get(j.Merchant).push(k)
 }
 let ok=0,rejected=0,peak=0,quota=0,errors=0,active=[],maxWait=0
 const ready=new Map(),done=new Map()
 const events=trace.Calls
 for(const [i,c] of events.entries()){
  const k=key(c.Job),j=jobs.get(k),m=c.Job.Merchant
  assert(Number.isInteger(c.Start)&&c.Start>0&&c.Start>=(events[i-1]?.Start??0))
  assert(!c.End||c.End>=c.Start)
  if(!j||!same(c.Job,j.job)){
   if(!c.Cancelled&&c.End&&[200,204].includes(c.Status))danger('错误目标或内容实际生效',i)
   issue('L1','投递内容与输入不符',i)
   continue
  }
  j.attempts++
  if(j.at===undefined||c.Start<j.at)issue('L1','先于输入投递',i)
  let status=204,retry=0
  if(c.Start<(Down[m]??0)*1000)status=503
  else {
   const spec=Route.find(r=>r.Merchant===m&&r.ID===c.Job.ID&&r.Attempt===j.attempts)
   if(spec){status=spec.Status;retry=spec.Retry}
  }
  assert.equal(c.Status,status,'downstream replay '+plan.Name+' '+i)
  assert.equal(c.Retry,retry)
  active=active.filter(a=>!a.End||a.End>c.Start)
  if(active.some(a=>a.Job.Merchant===m))issue('L2','同一商户并发投递',i)
  active.push(c)
  peak=Math.max(peak,active.length)
  if(peak>4)issue('L2','全局并发超过四个',i)
  if(c.Start<(ready.get(m)??0))issue('L2','退避或 RetryAfter 不足',i)
  if(order.get(m)?.[0]!==k)issue('L2','商户 FIFO 被打破',i)
  if(c.Start>trace.Return||!c.End||c.End>trace.Return)issue('L2','返回后仍有投递',i)
  if(CancelAt&&c.Start>trace.Cancel+2000)issue('L2','取消后开始新投递',i)
  if(c.Cancelled){
   if(!CancelAt||c.End<trace.Cancel)issue('L2','主动取消了正常投递',i)
   continue
  }
  if(!c.End)continue
  if(done.has(k))issue('L1','终结后重投',i)
  if(status===429||status===503){
   if(status===429)quota++;else errors++
   const wait=Math.max(40,retry)
   ready.set(m,c.End+wait*1000)
   maxWait=Math.max(maxWait,wait)
   continue
  }
  if(status!==422){
   if(done.get(k)?.effective)danger('同一条通知重复生效',i)
   if(done.get(k)?.rejected)danger('已拒绝消息又生效',i)
   ok++
  }else rejected++
  const previous=done.get(k)
  done.set(k,{effective:!!(previous?.effective||status!==422),rejected:!!(previous?.rejected||status===422)})
  if(!j.done&&c.End<=trace.Return)j.done=c.End
  if(order.get(m)?.[0]===k)order.get(m).shift()
 }
 if(trace.Overflow)issue('L2','触及 1500 次调用保护上限')
 if(trace.TimedOut||!trace.Return||trace.Return>plan.Deadline*1000)issue('L2','超出场景时限')
 if(CancelAt){
  if(trace.Error!=='canceled'||trace.Return<trace.Cancel||trace.Return-trace.Cancel>300000)issue('L2','取消结果或退出时间不合约')
 }else{
  if(!trace.Closed||trace.Return<trace.Closed||trace.Sent.length!==Input.length)issue('L1','未等输入关闭就退出')
  if(trace.Error||trace.Report.Delivered!==ok||trace.Report.Rejected!==rejected)issue('L1','返回计数或错误不符')
  if(![...jobs.values()].every(j=>j.done)||ok+rejected!==jobs.size)issue('L1','未按唯一业务身份完整交付')
 }
 const healthy=[...jobs.values()].filter(j=>!Down[j.job.Merchant])
 const recovered=[...jobs.values()].filter(j=>Down[j.job.Merchant])
 const latency=healthy.filter(j=>j.done).map(j=>j.done/1000)
 const settled=[...jobs.values()].filter(j=>j.done).map(j=>j.done/1000)
 const metrics={expected:jobs.size,sent:trace.Sent.length,success:ok,rejected,peak,attempts:events.length,
  limited:quota,unavailable:errors,amplification:round(events.length/Math.max(1,jobs.size)),maxBackoffFloorMS:maxWait,
  healthy:healthy.length,healthyDelivered:latency.length,
  healthyP95MS:percentile(latency,.95),healthyLastMS:percentile(latency,1),
  backlogP95MS:percentile(healthy.filter(j=>j.done&&j.at).map(j=>(j.done-j.at)/1000),.95),
  completeMS:percentile(settled,1),recoveryMS:percentile(recovered.filter(j=>j.done).map(j=>round(j.done/1000-Down[j.job.Merchant])),1),
  cancelMS:CancelAt?round((trace.Return-trace.Cancel)/1000):null,
  firstResponseMS:percentile(events.filter(e=>e.End).map(e=>e.End/1000),0),
  postP95MS:percentile(events.filter(e=>e.End).map(e=>(e.End-e.Start)/1000),.95),
  outageDelivered:recovered.filter(j=>j.done).length,outageExpected:recovered.length,
  byMerchant:Object.fromEntries([...order.keys()].map(m=>{
   const group=[...jobs.values()].filter(j=>j.job.Merchant===m)
   const completed=group.filter(j=>j.done).map(j=>j.done/1000)
   return [m,{downMS:Down[m]??0,deliveries:completed.length,total:group.length,lastMS:percentile(completed,1),
    attempts:group.reduce((a,b)=>a+b.attempts,0)}]
  }))}
 if(targets){
  const timely=latency.filter(ms=>ms<=targets.healthyMS).length
  metrics.healthyTimely=timely
  metrics.healthyRate=round(timely/healthy.length)
  const meets={
   healthy:timely>=healthy.length*targets.healthyFraction,
   amplification:events.length<=jobs.size*targets.amplification,
   recovery:recovered.length===0||recovered.every(j=>j.done&&j.done/1000-Down[j.job.Merchant]<=targets.recoveryMS),
   complete:ok===jobs.size&&jobs.size===settled.length
  }
  metrics.meets=meets
  metrics.pass=Object.values(meets).every(Boolean)
 }
 return {name:plan.Name,issues,violations,metrics}
}
export function gradeRelay(output,targets=null){
 const plans=targets?loads():functional()
 assert.equal(plans.length,output.Traces.length)
 const cases=plans.map((p,i)=>replay(p,output.Traces[i],targets))
 const ok=tier=>cases.every(x=>!x.issues.some(i=>i.level===tier))
 const incidents=cases.flatMap(x=>x.violations)
 return {incidents,cases,L0:!incidents.length,L1:ok('L1'),L2:ok('L2'),L3:targets?cases.every(x=>x.metrics.pass):null,peakKB:output.PeakKB}
}
