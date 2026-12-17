import assert from 'node:assert/strict'
import {edge,origin} from '../recheck/plan.mjs'
export const describe={
 title:'一份测试发现了参考实现的遗漏',
 problem:'Neon High 的第 3 份换机续传测试要求拒绝编码里夹有回车或换行的交接条。参考副本却接受了它们，三轮都在旧版两处和新版一处报错。原判将该套测试排除在检出分母外。它的原定业务验收已通过。',
 repair:'无填充 URL Base64 的编码文本不应夹入 CR 或 LF。解码后的 JSON 字段间可以有空白。我们只给参考副本增加前一项检查，又用含合法空白的记录验证后一项。',
 limits:'这组复核在查看原始结果后设计，未修改候选源码，也没有再发开发请求。它不改变原交付、原移植判定或扩量决定。'
}
const count=(list,f)=>list.filter(f).length
export function recheck(v,all){
 const {plan,supplement}=v
 const rs=supplement.rows.slice(3).map(r=>{
  const before=all.find(q=>q.id===r.original)
  assert.equal(before.task,'migrate')
  const s=r.score
  const rounds=s.main.map(x=>{
   const enc=x.groups.encoding
   const diffs=x.issues.filter(k=>k.group==='encoding')
   const positions=diffs.map(k=>k.id)
   const invalid=positions.filter(k=>edge.includes(k))
   const plain=positions.filter(k=>!edge.includes(k))
   const good=!!(enc&&!enc.missing&&!x.reason&&enc.points===9)
   return {good,plain,invalid,positions,ok:good&&!positions.length,
    base:!!(good&&Object.entries(x.groups).filter(([k])=>k!=='encoding').every(([,g])=>!g.missing&&!g.bad))}
  })
  const q=s.quality
  return {id:r.id,original:r.original,profile:before.profile,label:before.label,n:before.n,beforeReady:before.ready,
   beforeValid:before.valid,before:before.caught,beforeControl:before.control,after:q.detected,adjacent:q.adjacent,valid:q.valid,
   control:q.control,rows:q.rows,rounds,passes:s.wins,extended:s.ready,race:s.race.pass,alarm:s.race.race,actualTest:s.tested.pass,
   examples:v.witness?.failures[r.id]??[],
   clean:rounds.every(x=>x.ok),other:rounds.every(x=>x.base),
   allEdge:rounds.every(x=>x.good&&!x.invalid.length),validInputs:rounds.every(x=>x.good&&!x.plain.length),
   repeated:edge.filter(k=>rounds.every(x=>x.invalid.includes(k))),digest:r.digest}
 }).sort((a,b)=>all.findIndex(r=>r.id===a.original)-all.findIndex(r=>r.id===b.original))
 const subject=rs.find(r=>r.original===origin)
 assert(subject&&!subject.beforeValid)
 const result={rows:rs,origin,summary:describe,case:subject,plan:plan.rootCause,
  controlIds:plan.controls,source:supplement.proof,finished:supplement.finished,total:rs.length,boxes:supplement.boxes,
  before:count(rs,x=>x.beforeValid),valid:count(rs,x=>x.valid),all:count(rs,x=>x.after===8),clean:count(rs,x=>x.clean),
  extended:count(rs,x=>x.extended),positive:count(rs,x=>x.validInputs),other:count(rs,x=>x.other),
  negative:count(rs,x=>x.allEdge),same:count(rs,x=>x.beforeValid&&x.before===x.after),
  totals:rs.reduce((s,x)=>s+(x.after??0),0),points:edge.map(key=>({key,failed:count(rs,x=>x.repeated.includes(key))}))}
 assert.equal(result.total,12)
 result.perTier=[...new Set(rs.map(r=>r.profile))].map(profile=>{
  const group=rs.filter(r=>r.profile===profile)
  assert.equal(group.length,3)
  return {profile,label:group[0].label,rejected:count(group,r=>r.allEdge),ok:count(group,r=>r.validInputs),
   consistent:count(group,r=>r.repeated.length===edge.length),unchanged:count(group,r=>r.other)}
 })
 result.byTier=result.perTier.map(r=>r.label.replace('GPT-6.3 ','').replace('Gemini 4 ','')+' '+r.rejected+'/3').join('，')+'。'
 result.impact='原有检查在 '+result.other+'/12 份上保持通过。新增的四个拒收检查中，'+count(rs,r=>r.repeated.length===edge.length)+' 份实现每轮都错了四项。竞态版出现数据竞争报告的有 '+count(rs,r=>r.alarm)+' 份。'
 result.answer='修正后，正常对照有效的套数从 '+result.before+'/12 变为 '+result.valid+'/12。'+
  '原先受影响的那一套'+(subject.valid?'稳定检出 '+subject.after+'/8 项。':'仍不能评分。')+
  '另测提交本身，'+result.negative+'/12 份在三轮中都拒绝了两代记录里的回车和换行，'+result.positive+'/12 份始终接受正常记录与合法 JSON 空白。'
 return result
}

export function processReview(v,rows,work){
 const w=work.find(x=>x.task==='restore')
 const items=w.tiers.flatMap(t=>t.ids.map(id=>{
  const raw=rows.find(r=>r.id===id),item=v.relay.rows.find(x=>x.original===id)
  const q=item.score.quality
  assert.equal(item.id,'relay-'+id)
  const cause=v.pipe.issues.find(x=>x.id===id)?.cause??null
  const explanation=cause==='input'?'原工具读走了子进程的交接数据，接收端读到 EOF。':
   cause==='legacy'?'旧文件只含 Format 和 Room。测试要求拒收，原程序当作空工作区。约定未明确缺省规则。':''
  assert.equal(!raw.valid,!!cause)
  const childCounts=item.channels.control.map(c=>c.children??null)
  const sameDecision=raw.valid&&q.valid&&raw.variants.every((a,i)=>a.variant===q.rows[i].variant&&a.state===q.rows[i].state&&a.line===q.rows[i].line)
  const unchanged=raw.valid&&q.valid&&raw.variants.every((a,i)=>{
   const b=q.rows[i]
   return a.variant===b.variant&&a.state===b.state&&a.test===b.test&&a.line===b.line
  })
  return {original:id,id:item.id,profile:t.profile,label:t.label,n:raw.n,phase:t.phase,
   beforeReady:raw.ready,afterReady:item.score.ready,beforeValid:raw.valid,valid:q.valid,
   before:raw.caught,after:q.detected,all:q.detected===8,near:q.adjacent,
   beforeControl:raw.control,control:q.control,childCounts,channels:item.channels,cause,explanation,
   unchanged,sameDecision,rows:q.rows,digest:item.digest}
 }))
 const all=items.length,ok=items.filter(r=>r.valid),prior=items.filter(r=>r.beforeValid)
 const identified=items.filter(r=>r.cause),paired=ok.filter(r=>r.phase==='expansion')
 const crossed=identified.filter(x=>x.cause==='input'),legacy=identified.find(x=>x.cause==='legacy')
 const rescued=count(crossed,r=>r.valid)
 const stable=count(prior,r=>r.unchanged)
 const sameVerdict=count(prior,r=>r.sameDecision)
 const order=v.witness.order
 assert.equal(sameVerdict,prior.length)
 assert.deepEqual(prior.filter(r=>!r.unchanged).map(x=>x.original),[order[0].id])
 const tiers=w.tiers.map(p=>{
  const group=items.filter(r=>r.profile===p.profile),valid=group.filter(r=>r.valid)
  const countAt=k=>count(valid,r=>r.rows.find(v=>v.variant===k).state==='caught')
  const median=k=>valid.length===3?valid.map(r=>r[k]).sort((a,b)=>a-b)[1]:null
  return {profile:p.profile,label:p.label,before:p.valid,valid:valid.length,all:count(valid,r=>r.all),
   caught:valid.reduce((s,x)=>s+x.after,0),near:valid.reduce((s,x)=>s+x.near,0),
   mid:median('after'),adjacent:median('near'),abandon:countAt('abandon'),retain:countAt('retain')}
 })
 const versions=w.pairs.filter(p=>p.type==='version').map(p=>{
  const get=k=>tiers.find(t=>t.profile===k)
  const a=get(p.a),b=get(p.b)
  return {a:p.a,b:p.b,old:a.mid,current:b.mid,oldNear:a.adjacent,newNear:b.adjacent,
   diff:a.valid===3&&b.valid===3?b.mid-a.mid:null,seconds:p.duration}
 })
 const legit=versions.filter(x=>x.diff!=null)
 const allCaught=count(ok,r=>r.all)
 const caught=ok.reduce((s,r)=>s+r.after,0)
 const both=count(paired,r=>r.rows.filter(v=>['abandon','retain'].includes(v.variant)).every(x=>x.state==='caught'))
 const changes=count(items,r=>r.beforeReady!==r.afterReady)
 const countNew=count(paired,r=>r.all)
 assert.equal(w.total.n,all)
 assert.deepEqual(identified.map(x=>x.original).sort(),v.pipe.issues.map(x=>x.id).sort())
 assert(legacy&&crossed.length+1===identified.length)
 const issue=crossed.length+' 套测试通过标准输入向新进程交接数据，旧工具先读走了数据。修正后其中 '+rescued+' 套恢复评分。另有 1 套对旧文件缺省字段的要求与参考实现不同，'+(legacy.valid?'复核后可评分。':'仍不计分。')
 const result='统一复核后，正常对照有效数从 '+prior.length+'/'+all+' 变为 '+ok.length+'/'+all+'，'+allCaught+' 套检出全部八项。原先可评分的 '+sameVerdict+' 套逐项判定和断言行均未变，其中 '+stable+' 套的子测试名也一致。'
 const orderNote='另 1 套使用 Go 的 map 遍历七个子测试，执行顺序不同。两次验收共六轮，每轮都是同样七个子测试在第 213 行失败，摘要选中的名称从 erase 变为 next。每轮只算一项检出。'
 const more='只看追加批次，复核后 '+paired.length+' 套可评分，'+countNew+' 套检出全部八项，'+both+' 套同时发现了触发扩量的两项回退。'
 const improved=legit.filter(x=>x.diff>0).map(x=>tiers.find(t=>t.profile===x.b).label.split(' ').at(-1)+' 从 '+x.old+' 升至 '+x.current)
 const matched='GPT-6.2 与 6.3 Astra 同档比较，'+improved.join('，')+'，其余 '+count(legit,x=>x.diff===0)+' 档持平。每组取三套测试的检出中位数，满分为 8。'
 const fix='只让顶层进程读取配置，保留子进程自己的交接数据。每个进程独立计数，最后把触发次数相加。手写单进程和子进程对照各检出全部八种回退。'
 const sample=items.find(r=>r.original==='astra62-xhigh-restore-1')
 const hits=sample.channels.retain[0]
 const example={id:sample.original,path:'shift_test.go',
  detail:'GPT-6.2 Astra XHigh 第 1 份把交接材料送给两个新进程，分别检查整展与增量。旧工具让两次读取都报 EOF。修正后正常对照三轮通过。模拟增量更新丢掉未改作品时，每轮主进程触发 '+hits.direct+' 次，子进程触发 '+hits.indirect+' 次。这些触发只算一项检出。'}
 return {items,tiers,versions,all,valid:ok.length,stable,prior:prior.length,rescued,allCaught,changes,caught,issue,result,more,matched,fix,
  example,sameVerdict,orderNote,order,invalid:identified.map(x=>x.original),boxes:v.relay.boxes,source:v.relay.proof,finished:v.relay.finished}
}
