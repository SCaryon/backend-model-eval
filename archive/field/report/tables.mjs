import {label,efforts,nameOf,median,rounded,order,families} from './data.mjs'
import {tasks} from '../lib.mjs'
import {script} from '../judge/works.mjs'

const csvCell=x=>{
 const raw=x==null?'':x===true?'通过':x===false?'未通过':String(x)
 const safe=typeof x==='string'&&/^[\s]*[+=@-]/.test(raw)?"'"+raw:raw
 return /[",\r\n]/.test(safe)?'"'+safe.replaceAll('"','""')+'"':safe
}
const csv=rows=>{
 if(rows.some(r=>r.length!==rows[0].length))throw Error('nonrectangular CSV: '+JSON.stringify(rows[0]))
 return '\ufeff'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n'
}
const identifier=r=>[r.id,r.name,efforts[r.effort],label[r.task],r.n,r.phase==='pilot'?'试跑':'扩展']
const idheader=['会话','模型','档位','工单','第几次独立开发','批次']
export function contrasts(d){
 const pairs=[]
 for(const family of families){
  const own=d.matrix.filter(m=>m.name===family)
  for(const m of own.slice(1)){
   const prev=own[own.indexOf(m)-1]
   if(order.indexOf(m.effort)-order.indexOf(prev.effort)!==1)continue
   const delta=m.all.time.median-prev.all.time.median
   const tokens=prev.all.outputTokens.median,next=m.all.outputTokens.median
   pairs.push({family,from:prev.effort,to:m.effort,lower:prev.id,higher:m.id,
    before:prev.all.complete,after:m.all.complete,seconds:delta,ratio:prev.all.time.median?delta*100/prev.all.time.median:null,
    fromTime:prev.all.time.median,toTime:m.all.time.median,fromOutput:tokens,toOutput:next,
    outputChange:tokens>0&&Number.isFinite(next)?(next-tokens)*100/tokens:null,
    works:m.works.complete-prev.works.complete,relay:m.relay.complete-prev.relay.complete})
  }
 }
 return pairs
}
export function exportTables(d){
 const comparison=[['工具','模型','档位','独立开发次数','作品交付/3','作品全部达标/3','作品中位秒','通知交付/3','通知全部达标/3','通知中位秒',
 '交付通过/6','全部达标/6','三次均达标题组/2','新增测试与旧测试通过','go vet通过','L0无违约且有证据','L0违约','L0未知',
 'L1通过','L2通过','通知L3通过/3','通知达标轮数/15','全部开发中位秒','最少秒','最多秒','实现变动行中位数','新增测试行中位数',
 '双商户统计合格实现数','健康P95毫秒','最大恢复耗时毫秒','重试放大倍数','进程峰值KiB']]
 for(const p of d.matrix){
  const a=p.all
  comparison.push([p.tool,p.name,efforts[p.effort],a.n,p.works.accepted,p.works.complete,rounded(p.works.time.median,3),
   p.relay.accepted,p.relay.complete,rounded(p.relay.time.median,3),a.accepted,a.complete,tasks.filter(t=>p[t].complete===3).length,
   a.self,a.vet,a.L0,a.L0Fail,a.L0Unknown,a.L1,a.L2,a.L3,a.wins,rounded(a.time.median,3),a.time.min,a.time.max,
   a.lines.median,a.tests,a.perfCount,rounded(a.dualP95,3),rounded(a.dualRecovery,3),rounded(a.dualRetries,4),a.peakKB])
 }
 const attempts=[[...idheader,'工具','工具版本','请求型号','回传型号','开发开始UTC','开发结束UTC','开发秒','提交合规','业务构建','自测','新增通过测试数','go vet',
  'L0','L1','L2','L3','性能达标轮数','交付通过','全部达标','失败信号','实现文件','新增行','删除行','净增行','新增测试文件','测试行','事件数',
  'input_tokens','output_tokens','cached_input_tokens','cache_read_tokens','reasoning_output_tokens','thinking_tokens','工具异常类别','异常至下一事件秒','源码目录']]
 const grades=[[...idheader,'轮次','层级','场景','判定','断言或请求数','不符合数','定位信息']]
 const perf=[[...idheader,'第几轮复测','负载','L0至L2及测试合格实现','本轮整体达标','该负载达标','唯一消息','实际成功','健康量','健康按期送达数','按期比例','健康场景P95毫秒','健康入队到送达P95毫秒','单次回调P95毫秒','最终成功毫秒','各商户恢复耗时最大值毫秒','调用次数','放大倍数','429次数','503次数','峰值并发','本轮进程内存高水位KiB','健康','重试','恢复','完成','错误']]
 const misses=[[...idheader,'题组','请求序号','请求参数','查看者','使用前页','现象']]
 const cases=new Map(script().checks.map(c=>[c.id,c]))
 for(const r of d.rows){
  const key=identifier(r),u=r.usage??{},c=r.changed
  attempts.push([...key,r.tool,r.cli,r.model,r.observed.join(' ')||'未回传',r.started,r.finished,r.seconds,r.submitted,r.build,r.self?.pass,
   r.self?.newTests,r.vet,r.L0,r.L1,r.L2,r.L3,r.wins,r.accepted,r.complete,r.reasons.join(' / '),c.files,c.add,c.remove,c.net,c.tests,c.testLines,r.events,
   u.input_tokens,u.output_tokens,u.cached_input_tokens,u.cache_read_tokens,u.reasoning_output_tokens,u.thinking_tokens,
   r.signals.map(x=>x.category).join(' / '),r.signals.map(x=>x.nextMS==null?'—':x.nextMS/1000).join(' / '),'runs/field-130/submissions/'+r.id])
  for(const [name,g] of Object.entries(r.groups??{})){
   grades.push([...key,'功能',g.tier,name,!g.failures.length,g.checks,g.failures.length,g.failures.map(x=>x.id).join(' ')])
   for(const failure of g.failures){
    const q=cases.get(failure.id).q
    misses.push([...key,name,failure.id,q.Query,q.Viewer||'访客',q.Use,failure.note])
   }
  }
  const detail=(c,run)=>{
   const bad=[...c.issues,...c.violations]
   grades.push([...key,run,'业务与可靠性',c.name,!bad.length,null,bad.length,bad.map(z=>z.reason+(z.index!=null?' @'+z.index:'')).join(' / ')])
  }
  for(const c of r.cases??[])detail(c,'功能')
  for(const [i,s] of (r.reps??[]).entries()){
   if(s.failure)perf.push([...key,i+1,'执行失败',r.accepted,false,false,...Array(perf[0].length-12).fill(null),s.failure])
   for(const c of s.cases){
    const m=c.metrics
    detail(c,i+1)
    perf.push([...key,i+1,c.name,r.accepted,s.pass,m.pass,m.expected,m.success,m.healthy,m.healthyTimely,m.healthyRate,m.healthyP95MS,
     m.backlogP95MS,m.postP95MS,m.completeMS,m.recoveryMS,m.attempts,m.amplification,m.limited,m.unavailable,m.peak,s.peakKB,
     m.meets.healthy,m.meets.amplification,m.meets.recovery,m.meets.complete,[...c.issues,...c.violations].map(x=>x.reason).join(' / ')])
   }
  }
 }
 const diffs=[['模型','原档','较高档','原全部达标/6','新全部达标/6','作品变化','通知变化','开发中位秒变化','开发中位秒变化百分比',
  '原开发中位秒','新开发中位秒','原output_tokens中位数','新output_tokens中位数','同工具output_tokens中位数变化百分比'],
 ...contrasts(d).map(p=>[p.family,efforts[p.from],efforts[p.to],p.before,p.after,p.works,p.relay,rounded(p.seconds,3),rounded(p.ratio,2),
  rounded(p.fromTime,4),rounded(p.toTime,4),p.fromOutput,p.toOutput,rounded(p.outputChange,2)])]
 const sheets={comparison,attempts,checks:grades,performance:perf,regressions:misses,effort:diffs}
 if(d.diagnostic){
  sheets.tests=[[...idheader,'回归','可复核正常对照','判定','共同失败测试','共同断言行','触发次数1','触发次数2','触发次数3','机会1','机会2','机会3','测试1','测试2','测试3','测试记录路径']]
  for(const r of d.rows)for(const x of r.diagnostic.rows)sheets.tests.push([...identifier(r),x.name,r.diagnostic.reliable,
   d.diagnostic.notes[x.state],x.state==='caught'?x.test:null,x.state==='caught'?x.line:null,...(x.applied??[null,null,null]),
   ...(x.opportunities??[null,null,null]),...(x.outcomes.length?x.outcomes:[null,null,null]),'runs/field-diagnostics/'+r.id])
 }
 return Object.fromEntries(Object.entries(sheets).map(([k,rows])=>[k+'.csv',csv(rows)]))
}
