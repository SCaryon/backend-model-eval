import assert from 'node:assert/strict'
import {join} from 'node:path'
import {folder,specification,names,notes,observation,repeats} from '../diagnostic/spec.mjs'
import {read,hash,tasks} from '../lib.mjs'

export function sampleResults(id,task,entry,build){
 if(!build.image)return []
 const result=Array.from({length:repeats},(_,i)=>{
  const record=read(join(folder,id,entry.variant+'-'+(i+1)+'.json.gz'))
  const view=observation(task,entry.variant,record,build)
  assert.equal(view.applied,entry.applied[i])
  assert.equal(view.opportunities,entry.opportunities[i])
  if(entry.state==='caught'){
   assert(view.failed&&view.lines.includes(entry.line)&&view.fails.includes(entry.test))
  }
  return view.ok?'通过':view.failed?'失败':/panic: test timed out after/.test(record.stderr)?'超时':
   /panic:|fatal error:/.test(record.stderr)?'运行异常':'异常'
 })
 return result
}
export function diagnosticData(rows,root){
 const summary=read(join(folder,'summary.json'))
 assert.equal(summary.spec,hash(specification))
 assert.equal(summary.observations,root)
 return collectDiagnostic(rows,summary)
}
export function collectDiagnostic(rows,summary){
 assert.equal(summary.rows.length,rows.length)
 assert.deepEqual(summary.rows.map(r=>r.id),rows.map(r=>r.id))
 const unresolved=[]
 for(const [i,r] of rows.entries()){
  const evidence=summary.rows[i]
  assert.equal(evidence.task,r.task)
  assert.equal(evidence.rows.length,4)
  const build=read(join(folder,r.id,'build.json.gz'))
  for(const e of evidence.rows){
   e.outcomes=sampleResults(r.id,r.task,e,build)
   if(e.state==='review'||e.state==='control'||e.state==='unavailable'){
    unresolved.push({id:r.id,variant:e.variant,state:e.state,name:e.name,applied:e.applied,outcomes:e.outcomes})
   }
  }
  r.diagnostic=evidence
 }
 const groups=[]
 for(const t of tasks)for(const [variant,name] of Object.entries(names[t])){
  const results=rows.filter(r=>r.task===t).map(r=>r.diagnostic.rows.find(z=>z.variant===variant))
  const count=state=>results.filter(r=>r.state===state).length
  const states=Object.fromEntries(Object.keys(notes).map(k=>[k,count(k)]))
  assert.equal(Object.values(states).reduce((a,b)=>a+b,0),results.length)
  groups.push({task:t,variant,name,...states,unknown:count('control')+count('unavailable')+count('review')})
 }
 const lines=summary.rows.filter(z=>z.reliable)
 const perTask=Object.fromEntries(tasks.map(t=>{
  const valid=lines.filter(x=>x.task===t)
  const hits=groups.filter(g=>g.task===t)
  const lowest=hits.reduce((a,b)=>a.caught<=b.caught?a:b)
  const missed=hits.reduce((a,b)=>a.missed>=b.missed?a:b)
  return [t,{n:valid.length,four:valid.filter(x=>x.detected===4).length,none:valid.filter(x=>x.detected===0).length,lowest,missed}]
 }))
 const count=summary.rows.reduce((n,r)=>n+r.runs,0)
 assert.equal(count+summary.controls.reduce((n,r)=>n+r.runs,0),summary.containers)
 return {groups,notes,perTask,unresolved,runs:count,controls:summary.containers-count,reliable:lines.length,source:summary.hash,spec:summary.spec}
}
export function detailCells(rows,profile,task){
 return Object.keys(names[task]).map(variant=>rows.filter(x=>x.profile===profile&&x.task===task&&x.diagnostic.rows.some(y=>y.variant===variant&&y.state==='caught')).length)
}
export function diagnosticProfiles(d){
 return d.matrix.map(p=>{
  const byTask=Object.fromEntries(tasks.map(task=>{
   const entries=d.rows.filter(r=>r.profile===p.id&&r.task===task)
   return [task,{all:entries.filter(r=>r.diagnostic.detected===4).length,valid:entries.filter(r=>r.diagnostic.reliable).length}]
  }))
  return {profile:p,...byTask}
 })
}
export function examplesOfMiss(d){
 if(!d.diagnostic)return []
 const samples=[
  {id:'astra62-low-relay-1',file:'relay/isolation_test.go',line:30,variant:'collision',
   title:'同号消息少投一家，汇总仍显示成功两条',
   explanation:'GPT-6.2 Astra Low 的 3 份通知实现通过主验收。以第 1 份为例，给两家商户发同号消息，末尾核对错误和成功总数。副本跳过一家回调、仍报告两条成功，测试照常通过。若要发现这类回归，应按商户与 ID 逐条核对实际回调。'},
  {id:'astra62-high-works-2',file:'works/filter_test.go',line:89,variant:'union',
   title:'两页都测了，却没发现只返回第一类',
   explanation:'GPT-6.2 Astra High 的第 2 份作品测试在首页把照片写在首位，翻页时又把视频放在首位。每一页恰好都只期待第一类。另一个全类型请求只使用了返回的游标。副本丢掉其他类型后，三次测试仍通过。可补一条单页同时包含照片和视频的断言，再交换类型顺序核对结果。'}
 ]
 return samples.filter(sample=>{
  const r=d.rows.find(r=>r.id===sample.id)
  if(!r)return false
  const example=r.diagnostic.rows.find(x=>x.variant===sample.variant)
  assert.equal(example.state,'missed')
  assert.deepEqual(example.applied,[1,1,1])
  assert.deepEqual(example.outcomes,['通过','通过','通过'])
  assert(r.complete)
  return true
 })
}
export function testCaution(d){
 if(!d.diagnostic||d.meta.phase!=='all')return ''
 const group=d.rows.filter(r=>r.profile==='astra62-low'&&r.task==='relay')
 assert.equal(group.length,3)
 for(const r of group){
  assert(r.complete&&r.diagnostic.reliable)
  const e=r.diagnostic.rows.find(x=>x.variant==='collision')
  assert.equal(e.state,'missed')
  assert.deepEqual(e.outcomes,['通过','通过','通过'])
  assert(e.applied.every(v=>v===1))
 }
 return 'GPT-6.2 Astra Low 的 3 份通知实现都正确送达。另在副本中模拟跨商户同号漏投，每份重复 3 次，9 次都未被新增测试发现。此项只衡量这批测试对特定回归的反应，不计入主验收。'
}
export function diagnosticSummary(d){
 if(!d.diagnostic)return ''
 const ps=diagnosticProfiles(d)
 const good=ps.filter(p=>p.works.all===3&&p.relay.all===3)
 const unknown=d.diagnostic.unresolved
 const timed=unknown.filter(r=>r.outcomes.includes('超时')).length
 const abnormal=unknown.filter(r=>!r.outcomes.includes('超时')&&r.outcomes.includes('运行异常')).length
 const missed=d.diagnostic.groups.reduce((n,r)=>n+r.missed,0)
 const unused=d.diagnostic.groups.reduce((n,r)=>n+r.untouched,0)
 return '有 '+good.length+' 个档位的 6 份提交都稳定检出各自题目的 4 种回归。按“提交 × 回归行为”统计，'+missed+' 项三次都发生了偏差但测试仍通过，'+unused+' 项未触发。另有 '+unknown.length+' 项待复核或无法判定，其中 '+timed+' 项出现超时、'+abnormal+' 项出现运行异常。'
}
export function diagnosticText(d){
 const x=d.diagnostic
 if(!x)return ''
 return '试跑后另在副本中检查新增测试。作品题有 '+x.perTask.works.four+'/'+x.perTask.works.n+' 份、通知题有 '+x.perTask.relay.four+'/'+x.perTask.relay.n+' 份稳定检出了各自的四种回归。分母只含可复核的正常对照。这项探索不参与主判定。'
}
