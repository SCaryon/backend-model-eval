import {dec,label,choose,count,median} from './data.mjs'
export const num=n=>n==null?'—':String(n).replace(/\B(?=(\d{3})+(?!\d))/g,',')
export const sign=n=>n==null?'—':(n>0?'+':'')+n
export const rate=x=>x==null?'—':dec(x,2)+'×'
export const ratio=(a,b)=>Number.isFinite(a)&&b>0?a+'/'+b:'—'
export const short=k=>label(choose(k)).replace('GPT-6.','6.').replace(' Astra','').replace('Gemini 4 ','')
export const sceneText={
 migrate:{
  title:'旧电脑交出了第一张，新电脑还要从头再来吗？',
  intro:'河岸展已签收 dawn。交班时换了电脑，又有人补拍了一张 breeze。新电脑应该沿用原来的展册和位置。',
  a:'旧机已收 dawn',b:'换机后页长改为 2',c:'只交付 plum 和 fern',
  before:'拒收旧交接条，返回 cursor',after:'从 plum 接上，终点仍为第 1 版',
  effect:'收到第几张，要在所选相册里计算。改页长不应漏掉照片，也不能把后来补拍的照片夹进旧批次。',
  names:['选区续传','锁定版本','空值区别','缺失起点','重名字段','剩余数','不重复发','末条位置']
 },
 restore:{
  title:'新展只传了一半，明早开机应该看到哪一版？',
  intro:'值班员保存了换展进度。当时旧展还在播放，新展的四张作品只收到了两张。第二天要从备用机继续。',
  a:'旧展仍在屏幕上',b:'新展收到 2 张后保存',c:'换机保留旧展和进度',
  before:'备用机拒绝载入，返回 image',after:'新进程载入成功，保留终端状态',
  effect:'已上屏内容和暂存内容要分开。抢先换展会让观众看到半套作品，丢掉进度则得从头再传。',
  names:['暂停重开','提前上屏','取消重来','改页重送','尾页重送','暂存数量','取消保展','保留旧作']
 },
 receipt:{
  title:'今天只剩一张，昨天的回执也该变成一张吗？',
  intro:'东廊先登记松、兰两张，后来撤下松。整理完再重开，编辑器重送的是昨天第一张单，盘点却少了一件。',
  a:'首次登记 2 张',b:'撤下 1 张后整理重开',c:'原单仍报 2 张',
  before:'Rev = 1，Live = 1',after:'Rev = 1，Live = 2',
  effect:'回执记录当时的结果。重送旧单既不能重复登记，也不能用今天的在展数覆盖昨天的回执。',
  names:['原单计数','不同设备','编辑顺序','标签等价','整单回滚','基线边界','保留版本','同票变更']
 }
}
export function gateFact(w){
 const e=w.gate.evidence.find(x=>choose(x.higher).name===choose(x.lower).name)??w.gate.evidence[0]
 if(!e){
  const v=w.gate.by.map(g=>g.delivered)
  if(w.gate.reason==='ceiling'){
   const {higher,lower,keys}=w.split
   if(!keys.length)return '12 份全部交付。没有任何一对档位在相邻回退上达到 3/3 对 0/3。'
   const name=w.variants.find(x=>x.key===keys[0]).name
   return '12 份全部交付。同方向的 3/3 对 0/3 最多一项，例如 '+short(higher)+' 与 '+short(lower)+' 的「'+name+'」。门槛要求至少两项。'
  }
  if(w.gate.reason==='unconfirmed')return '四档最多相差 '+(Math.max(...v)-Math.min(...v))+' 份。'+w.why+'。'
  return w.why+'。'
 }
 const a=short(e.higher),b=short(e.lower)
 if(e.kind==='delivery'){
  const n=p=>w.gate.by.find(x=>x.profile===p).delivered
  return a+' 完整交付 '+n(e.higher)+'/3，'+b+' 为 '+n(e.lower)+'/3。后者有 '+e.ids.length+' 份在 '+e.point+' 连续三轮出错。'
 }
 const keys=e.keys.map(k=>sceneText[w.task].names[w.variants.findIndex(v=>v.key===k)])
 return '12 份全部交付。'+a+' 与 '+b+' 在「'+keys.join('」「')+'」上均为 3/3 对 0/3。'
}
export function expanded(d){
 const w=d.work.find(x=>x.task==='restore')
 const tests=d.rows.filter(r=>r.phase==='expansion'&&r.task===w.task&&r.valid)
 const extra=d.extra
 const cases=['abandon','retain'].map(k=>{
  const option=w.variants.find(x=>x.key===k)
  const vs=tests.map(r=>r.variants.find(x=>x.variant===k))
  return {key:k,name:option.name,detected:count(vs,v=>v.state==='caught'),missed:count(vs,v=>v.state==='missed'),
   untouched:count(vs,v=>v.state==='untouched'),review:count(vs,v=>v.state==='review')}
 })
 const both=count(tests,r=>cases.every(c=>r.variants.find(v=>v.variant===c.key).state==='caught'))
 const version=w.pairs.filter(p=>p.type==='version')
 const ready=orderedOutcomes(version,'ready')
 const change=orderedOutcomes(version.filter(p=>p.complete),'caught')
 const more='新增 '+extra.n+' 份中，'+extra.submitted+' 份合规提交，'+extra.ready+' 份完整交付。'+extra.valid+' 套新增测试可评分，其中 '+extra.all+' 套检出全部八项。'
 const focus='触发扩量的两项回退中，能发现取消后丢失原展板的有 '+ratio(cases[0].detected,tests.length)+' 套，能发现增量更新时丢失未改作品的有 '+ratio(cases[1].detected,tests.length)+' 套。两项都能检出的是 '+ratio(both,tests.length)+' 套。'
 const result='同档换版的 '+ready.n+' 组里，GPT-6.3 的完整交付数在 '+ready.up+' 组更高、'+ready.same+' 组持平、'+ready.down+' 组更低。可比较检出的 '+change.n+' 组中，检出中位数分别有 '+change.up+' 组更高、'+change.same+' 组持平、'+change.down+' 组更低。'
 return {more,focus,result,cases,both,ready,change}
}
export function effortPairs(d){
 return d.work.flatMap(w=>w.pairs.filter(p=>p.type==='effort'&&p.phases.every(f=>f==='pilot')).map(p=>{
  const g=k=>w.tiers.find(x=>x.profile===k)
  return {...p,order:w.title,name:g(p.a).name,low:g(p.a),high:g(p.b)}
 }))
}
function orderedOutcomes(xs,k){
 return {up:count(xs,x=>x[k]>0),same:count(xs,x=>x[k]===0),down:count(xs,x=>x[k]<0),n:xs.length}
}
const comparison=(o,n)=>n+'方面，High 在 '+o.up+' 组更多，'+o.same+' 组持平，'+o.down+' 组更少。'
export function diagnostics(w){
 const list=w.variants.map((v,i)=>({...v,short:sceneText[w.task].names[i]}))
 const weakest=[...list].filter(v=>v.adjacent).sort((a,b)=>a.pilot.caught-b.pilot.caught)[0]
 const bad=w.failureGroups.filter(g=>g.issues).sort((a,b)=>b.issues-a.issues)
 const p=w.pilot
 const main=bad.length?'普通验收中，「'+bad[0].name+'」出现可核对偏差的提交有 '+bad[0].issues+' 份。':'普通验收未记录到可单独归因的业务偏差。'
 const x=weakest.pilot
 const near=p.valid?'相邻回退中，「'+weakest.name+'」的稳定检出为 '+x.caught+'/'+p.valid+'。'+
  (x.untouched+x.missed+x.review?'另有 '+x.untouched+' 份未触发、'+x.missed+' 份触发后仍通过'+(x.review?'、'+x.review+' 份待复核':'')+'。':''):'没有可评分的测试对照。'
 return {list,weakest,bad,main,near,gate:gateFact(w),scene:sceneText[w.task]}
}
// Post-hoc sensitivity analysis. Each ticket uses the same reader for all four tiers.
export function matchedAfterReview(d){
 const captures=new Map([
  ...d.review.rows.map(r=>[r.original,r.adjacent]),
  ...d.recovery.items.map(r=>[r.original,r.near])
 ])
 const eligible=d.rows.filter(r=>r.phase==='pilot')
 const pairs=effortPairs(d).map(p=>{
  const w=d.work.find(w=>w.task===p.task)
  const pick=k=>eligible.filter(r=>r.task===p.task&&r.profile===k)
   .map(r=>r.task==='receipt'?r.adjacent:captures.get(r.id))
  const low=pick(p.a),high=pick(p.b),complete=low.length===3&&high.length===3&&low.concat(high).every(Number.isFinite)
  const total=a=>complete?a.reduce((s,n)=>s+n,0):null
  return {task:p.task,code:w.code,a:p.a,b:p.b,name:p.name,complete,low:total(low),high:total(high),possible:3*w.near}
 })
 const series=[...new Set(pairs.map(p=>p.name))].map(name=>{
  const group=pairs.filter(r=>r.name===name&&r.complete)
  const sum=k=>group.reduce((s,r)=>s+r[k],0)
  const low=sum('low'),high=sum('high'),possible=sum('possible')
  return {name,low,high,possible,tasks:group.map(g=>g.code),
   line:(name.includes('Astra')?'Astra':'Neon')+' '+ratio(low,possible)+' → '+ratio(high,possible)}
 })
 const note='换机续传和中断恢复各用整题复核结果，重放回执沿用原判。每题两档各三份都能评分才纳入。'
 const detail='复核后，'+count(pairs,p=>p.complete)+' 组可比较。试跑相邻回退检出合计（Low → High）为 '+series.map(t=>t.line).join('，')+'。'
 return {pairs,series,note,detail}
}
export function narrative(d){
 const pairs=effortPairs(d),valid=pairs.filter(p=>p.complete)
 const ready=orderedOutcomes(pairs,'ready'),caught=orderedOutcomes(valid,'caught'),adjacent=orderedOutcomes(valid,'adjacent')
 const ratios=pairs.map(p=>p.duration).filter(Number.isFinite)
 const p=d.pilot
 const amount=median(ratios)
 const first='36 次独立开发中，'+p.complaint+' 份通过了投诉现场的三轮检查，'+p.ready+' 份达成完整交付。'+
  (p.withComplaintOnly?'其中有 '+p.withComplaintOnly+' 份修好了现场，仍在后续验收中未能交付。':'')
 const second='三张工单各比较两个系列。High 的开发用时中位数为 Low 的 '+dec(Math.min(...ratios),2)+' 至 '+dec(Math.max(...ratios),2)+' 倍。'+(ready.same===6?'六组的完整交付份数都持平。':comparison(ready,'完整交付'))
 const third=valid.length?'按每档的检出中位数看，High 在 '+caught.up+' 组检出更多，'+caught.same+' 组持平，'+caught.down+' 组更少。只看相邻回退，分别是 '+adjacent.up+'、'+adjacent.same+'、'+adjacent.down+' 组。':'没有双方正常对照均有效的完整配对。'
 const quality='正常对照有效的 '+p.valid+' 套测试中，'+p.all+' 套检出了全部八种回退。原有问题检出 '+(p.checks-p.near)+'/'+(p.possible-p.adjacentMax)+' 项，相邻回退检出 '+p.near+'/'+p.adjacentMax+' 项。'
 const expansion=d.allowed.length?d.work.filter(w=>w.gate.expand).map(w=>w.title).join('、')+'达到门槛，追加 '+d.extra.n+' 次开发。共执行 '+d.total.n+' 次。':'三题均未达到扩量门槛，止于 36 次开发。'
 const verdict=ready.same===6?'六组交付持平':ready.up===0?'六组中，High 的交付数都没有超过 Low':ready.up===6?'六组里，High 都交付得更多':'六组里，High 有 '+ready.up+' 组交付更多'
 const totals=d.balanced.filter(x=>x.effort==='low').map(a=>{
  const cohort=valid.filter(p=>p.name===a.name)
  const sum=(side,key)=>cohort.reduce((s,p)=>s+p[side][key],0)
  const max=sum('low','adjacentMax'),left=sum('low','near'),right=sum('high','near')
  return {name:a.name,n:cohort.length,orders:cohort.map(p=>p.order),left,right,max,
   text:(a.tool==='codex'?'Astra':'Neon')+'（'+cohort.length+' 题）从 '+ratio(left,max)+' 变为 '+ratio(right,max)}
 })
 const direct='只看双方各有三套有效对照的工单。升到 High 后，相邻回退检出数在 '+totals.map(x=>x.text).join('，')+'。'
 const detail=d.work.map(diagnostics)
 return {pairs,ready,caught,adjacent,amount,verdict,first,second,third,quality,expansion,detail,totals,direct,expanded:expanded(d),pairedReview:matchedAfterReview(d)}
}

// A post-run example for explaining the evidence. Never imported by any decision code.
export function illustration(d){
 const w=d.work.find(t=>t.task==='restore')
 const v=w.variants.find(t=>t.key==='progress')
 const x=d.rows.find(r=>r.id==='astra63-high-restore-1')
 const y=d.rows.find(r=>r.id==='astra63-low-restore-1')
 const of=r=>r.variants.find(t=>t.variant===v.key)
 const pass=of(x),skip=of(y)
 if(!x.ready||!y.ready||pass.state!=='caught'||skip.state!=='missed')throw Error('example does not match recorded results')
 return {x,y,pass,skip,w,v}
}
export const exampleText={
 title:'传了 1 页、2 张作品，已收数应该填几？',
 intro:'两份 Astra 提交都修好了换展。随后单独把「按作品数计进度」改成「按页数计进度」，只拿它们写的测试来验。',
 low:'Low 的一组断言每页只传一张，页数恰好等于作品数。另一个多张一页的场景用先前读数检查状态有没有变化。即使第一次读到的是错的，前后仍能相等。',
 high:'High 让第一页装两张作品，在读进度前明确写下 Received = 2。若代码改报 1 页，这条断言就会失败。',
 note:'这是验收后挑出的解释样例。只比较这两份提交，不能用来概括整个档位，也不参与扩量判定。'
}
