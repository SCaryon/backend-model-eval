import {median,label,nameOf,efforts,download} from './data.mjs'
import {contrasts} from './tables.mjs'
import {read,tasks} from '../lib.mjs'
import {diagnosticText,diagnosticProfiles,diagnosticSummary,examplesOfMiss,testCaution} from './diagnostic.mjs'

export const n=(x,d=1)=>Number.isFinite(x)?x.toFixed(d):'—'
export const perc=(a,b)=>b?n(100*a/b,1)+'%':'—'
export const signed=x=>x>0?'+'+x:String(x)
export const narrow=p=>p.name.replace('GPT-','').replace('Gemini 4 ','')+' '+efforts[p.effort]
export const pOf=(d,id)=>d.matrix.find(p=>p.id===id)
export function diagnosticTime(d){
 if(!d.diagnostic)return ''
 const observed=diagnosticProfiles(d).filter(g=>g.works.all===3&&g.relay.all===3).map(g=>g.profile).sort((a,b)=>a.all.time.median-b.all.time.median)
 if(!observed.length)return ''
 return '有 '+observed.length+' 档在两题各 3 份提交中均检出四种回归。其中 '+nameOf(observed[0])+' 开发中位用时最短，为 '+n(observed[0].all.time.median)+' 秒。'
}
export const safeMD=s=>String(s).replace(/\|/g,'\\|').replace(/[\n\r]+/g,' ')
export function findings(d){
 const fastest=pOf(d,d.stable[0])
 const works=pOf(d,d.leaders[0]),relay=pOf(d,d.leaders[1]),health=pOf(d,d.health)
 const changes=contrasts(d)
 const more=changes.filter(x=>x.after>x.before),slower=changes.filter(x=>x.seconds>0)
 const unchanged=changes.filter(x=>x.after===x.before)
 const lower=changes.filter(x=>x.after<x.before)
 const watch=d.issues[0]
 const all=d.matrix.length,ceiling=d.matrix.filter(p=>p.all.complete===6).length
 const message=fastest?
  '两题各 3 次都达标的有 '+ceiling+' 个档位。其中 '+nameOf(fastest)+' 的 6 次开发用时中位数最短，为 '+n(fastest.all.time.median)+' 秒。':
  '本轮没有档位在两题的 6 次开发中全部达标。选型时应分开看工单和失败原因。'
 const advice=[
  ['两题稳定交付',fastest,fastest?'6/6 · 中位 '+n(fastest.all.time.median)+' 秒':'没有 6/6 的档位'],
  ['作品迭代用时',works,works?'3/3 · 中位 '+n(works.works.time.median)+' 秒':'没有 3/3 的档位'],
  ['通知开发用时',relay,relay?'3/3 · 中位 '+n(relay.relay.time.median)+' 秒':'没有 3/3 的档位'],
  ['故障期健康消息',health,health?'3/3 · 双商户 P95 中位 '+n(health.relay.dualP95)+' 毫秒':'没有 3/3 的档位']
 ]
 const effort=changes.length===0?'本批没有相邻档位的配对。':unchanged.length===changes.length?
  '同系列的 '+changes.length+' 组相邻档位中，升档后达标次数全部持平，'+slower.length+' 组的开发用时中位数增加。':
  '同系列相邻档位共 '+changes.length+' 组。升档后 '+more.length+' 组达标次数增加，'+unchanged.length+' 组持平，'+lower.length+' 组减少。'+slower.length+' 组的开发用时中位数增加。'
 const weak=watch?'最常见的未达标信号是'+label[watch.task]+'中的“'+watch.reason+'”，涉及 '+watch.ids.length+' 次独立开发。':'每个档位都过了同一组门槛。仅凭这两题无法判断谁在更复杂的项目中更可靠。'
 return {fastest,works,relay,health,more,slower,unchanged,lower,changes,message,advice,effort,weak}
}
const sortValues=arr=>arr.filter(Number.isFinite).sort((a,b)=>a-b)
export function performanceStats(d){
 const acceptable=d.rows.filter(r=>r.accepted&&r.performance)
 const all=d.rows.filter(r=>r.task==='relay'&&r.reps)
 const perf=all.flatMap(r=>r.reps)
 const results=['正常突发','单商户热点','双商户与限流'].map((name,i)=>{
  const rows=acceptable.map(r=>r.performance[i])
  const records=perf.map(x=>x.cases?.[i]?.metrics).filter(Boolean)
  const values=['healthyP95MS','backlogP95MS','postP95MS','amplification','recoveryMS','completeMS']
  return {name,total:records.length,wins:records.filter(r=>r.pass).length,
   failures:Object.fromEntries(['healthy','amplification','recovery','complete'].map(k=>[k,records.filter(r=>!r.meets[k]).length])),
   ...Object.fromEntries(values.map(k=>[k,median(rows.map(v=>v[k]))]))}
 })
 return {eligible:acceptable.length,all:all.length,valid:perf.filter(r=>!r.failure).length,
  split:all.filter(r=>r.wins>0&&r.wins<5).length,results}
}
export function controls(){
 const rows=read('runs/field-calibration.json').samples
 return ['reference','slow'].map(k=>{
  const item=rows.find(x=>x.task==='relay'&&x.key===k)
  const stat=i=>{const a=sortValues(item.runs.map(x=>x[i].p95));return {min:a[0],max:a.at(-1),median:median(a)}}
  return {key:k,name:k==='reference'?'分商户调度':'串行投递',wins:item.wins,normal:stat(0),hot:stat(1),dual:stat(2)}
 })
}
export function worksExample(d){
 const a=d.work.example
 return '用 '+a.after+' 的游标继续请求 '+a.current+'。两页之间有作品被删除、改为仅自己可见，另有作品修改了类型。按旧快照续页应返回 '+a.expected.join('、')+'。若不检查即时撤回，会多返回 '+a.removed.join(' 和 ')+'。若用最新类型筛选旧卡片，则错误地收进 '+a.wrongKind.join('、')+'。'
}
export function familyFootprint(d){
 return d.byFamily.map(b=>{
  const w=b.byTask.works,r=b.byTask.relay
  return [b.name,w.n,r.n,w.lines.median,w.tests,r.lines.median,r.tests]
 })
}
export const sharedScope=d=>d.meta.phase==='all'?'只比较四款模型都有的 Low、Medium 和 High，每款每题 9 份提交。':'试跑只比较 Low 和 High，每款每题 6 份提交。'
export function effortUsage(d){
 const pairs=contrasts(d)
 const full=pairs.filter(k=>Number.isFinite(k.outputChange))
 const larger=full.filter(k=>k.outputChange>0).length
 const less=full.filter(k=>k.seconds<0&&k.outputChange<0).map(k=>k.family+' '+efforts[k.from]+' → '+efforts[k.to])
 if(!full.length)return ''
 return '按同一工具返回的 output_tokens 字段，'+full.length+' 组中有 '+larger+' 组的中位数增加。'+(less.length?'开发时间与输出用量同时减少的是 '+less.join('、')+'。':'')+'各档仅 6 次观测。工具间计量口径不同，不能据此推算账单。'
}
export function markdown(d){
 const {meta:m,total:t,per,rows,matrix}=d
 const k=findings(d),perf=performanceStats(d),cal=controls()
 const pilot=m.phase==='pilot'
 const out=['# 后端模型评测 · '+(pilot?'四档试跑':'19 档交付实测')+' · v'+m.version,'',
  '截至 '+m.day+'，两套原生工具完成 '+t.n+' 次独立开发。每题每档各 3 次。通知题每份可构建的代码另做 5 轮串行负载验收。','',
  '**'+t.complete+'/'+t.n+' 次全部达标**，'+t.accepted+' 次通过交付基线。'+k.message,'',
  ...(!pilot&&d.diagnostic?['**维护时要留意的地方**　'+testCaution(d)+' [查看测试复核](#regression-tests)','']:[]),
  (pilot?'试跑数据用于检验题面与规则，尚未覆盖其余档位。':'[下载交互报告、PDF 与完整证据包]('+download+') · [可打印 PDF](../../output/pdf/后端模型评测-v1.3.0.pdf) · ')+
  '[全档表](comparison.csv) · [每次开发](attempts.csv) · [原始规则](../../field/protocol.md) · [验收复核](../../field/README.md)','',
  '## 按工作目标选档位','',
  '| 目标 | 原生工具组合 | 本轮观测 |','| --- | --- | --- |']
 for(const [goal,p,result] of k.advice)out.push('| '+[goal,p?p.tool+' · '+nameOf(p):'—',result].join(' | ')+' |')
 out.push('','先筛选对应任务 3/3 或两题 6/6，再比较开发用时或健康消息延迟。健康消息按双商户故障下每份提交的五轮 P95 中位数，再取档位内中位数。时间包含 CLI 等待、编码和自测。','',
  '## 每次开发与连续通过','',
  '| 范围 | 次数 | 合规提交 | 测试通过 | L0 违约 / 未知 | 交付通过 | 全部达标 | 单次样本达标比例 | 3/3 题组 |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |')
 for(const task of [...tasks,'all']){
  const z=task==='all'?t:per[task]
  out.push('| '+[label[task]??'合计',z.n,z.submitted,z.self,z.L0Fail+' / '+z.L0Unknown,z.accepted,z.complete,perc(z.complete,z.n),
   (task==='all'?d.stableTasks:matrix.filter(p=>p[task].complete===3).length)+'/'+(z.n/3)].join(' | ')+' |')
 }
 out.push('','“交付通过”要求合规提交、可构建、自测和历史测试通过，并满足业务底线、功能、可靠性。“全部达标”对通知题额外要求三种负载同轮达标至少 4/5 轮。作品题无性能门槛。不因为交付失败而抹去单项诊断。','',
  '## 全档结果','',
  '| 工具与档位 | 作品达标 | 作品中位秒 | 通知交付 | 通知达标 | 通知中位秒 | 全部达标 | 双故障 P95 毫秒 | 最大恢复毫秒 | 放大倍数 |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |')
 for(const p of matrix)out.push('| '+['['+nameOf(p)+'](#'+p.id+')',p.works.complete+'/3',n(p.works.time.median),p.relay.accepted+'/3',p.relay.complete+'/3',n(p.relay.time.median),p.all.complete+'/6',
  n(p.relay.dualP95),n(p.relay.dualRecovery),n(p.relay.dualRetries,3)].join(' | ')+' |')
 out.push('','耗时统计含全部计划内实际开发。仅对交付通过的通知实现统计延迟和重试，末三列先在同一份实现的五轮内取中位数，再在该档可比实现间取中位数。恢复按两家故障商户分别清空的耗时取较大值。每个档位每题只有三份，不据小差异推断模型优劣。','',
  '## 作品筛选与历史兼容','',
  '每份实现回答同一批请求。下表的“实测符合”合计所有开发，最后四列分别统计单份对照未通过的请求数。对照均在模型作答前完成，不参与选档。','',
  '| 检查项目 | 每份请求 | 实测符合 | 未改旧版 | 漏撤回 | 缓存少条件 | 快照用新类型 |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: |')
 for(const g of d.work.groups)out.push('| '+[g.name,g.checks,g.matches+'/'+g.observed,g.failures.legacy,g.failures.revoked,g.failures.cache,g.failures.stale].join(' | ')+' |')
 out.push('','**翻页示例**　'+worksExample(d)+' [对照程序](../../field/control/source.mjs) · [查看每次请求的方法](../../field/README.md)','',
  '## 局部故障下的表现','',
  '在 '+perf.all+' 份可构建的通知实现中，有 '+perf.eligible+' 份达到交付基线，'+perf.split+' 份在 5 轮性能验收中既有达标也有未达标。每轮包括三种负载。下表的达标轮次覆盖所有取得观测的实现，速度和重试仅汇总交付通过的实现。','',
  '| 负载 | 达标轮次 | 健康 P95 毫秒 | 从入队算 P95 毫秒 | 恢复毫秒 | 放大倍数 |','| --- | ---: | ---: | ---: | ---: | ---: |')
 for(const x of perf.results)out.push('| '+[x.name,x.wins+'/'+x.total,n(x.healthyP95MS),n(x.backlogP95MS),n(x.recoveryMS),n(x.amplification,3)].join(' | ')+' |')
 out.push('','目标为场景开始 800 毫秒内至少 95% 健康消息送达，恢复后 1,000 毫秒内清空受影响商户，尝试次数不超过唯一消息数的 1.20 倍，且每条消息成功一次。各项根据未舍入值判定。[五轮负载明细](performance.csv) · [验收明细](checks.csv)','')
 if(d.independent){
  const x=d.independent
  const lat=matrix.map(p=>p.relay.dualP95)
  const recovery=matrix.toSorted((a,b)=>a.relay.dualRecovery-b.relay.dualRecovery)[0]
  out.push('### 独立复算','',
   '每轮重放相同的三种负载。每个场景内按商户和消息 ID 去重，然后跨轮累加。前四个数量列为单轮输入，最后三列统计全部 '+x.rounds+' 轮。','',
   '| 负载 | 输入条数 | 去重后 | 健康 | 持续故障 | 调用总数 | 429 次数 | 503 次数 |',
   '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |')
  for(const a of x.scenarios)out.push('| '+[a.name,a.inputs,a.jobs,a.healthy,a.impaired,a.total.calls,a.total.limited,a.total.unavailable].join(' | ')+' |')
  out.push('','按原始回调另算一次，'+x.series+' 组负载共 '+x.inputs+' 条输入，去重后合计 '+x.jobs+' 条均各成功一次。共 '+x.calls+' 次调用，'+x.limited+' 次返回 429、'+x.unavailable+' 次返回 503。'+x.timely+'/'+x.healthy+' 条健康消息按期送达。最慢一组的健康 P95 为 '+n(x.peaks.p95MS)+' 毫秒，最慢商户恢复耗时 '+n(x.peaks.recoveryMS)+' 毫秒。最高重试放大为 '+n(x.maxAmplification,3)+' 倍。','',
   '双商户故障下，'+matrix.length+' 档健康 P95 的档位中位数在 '+n(Math.min(...lat))+' 至 '+n(Math.max(...lat))+' 毫秒之间，差距只有 '+n(Math.max(...lat)-Math.min(...lat))+' 毫秒。'+nameOf(recovery)+' 的故障商户恢复中位数最短，为 '+n(recovery.relay.dualRecovery)+' 毫秒。两项指标衡量不同的等待，不宜把几毫秒的顺序解释为稳定优势。','',
   '另将 '+x.worksResponses+' 个作品响应逐条与参考实现的实际返回做结构化比较，全部一致。游标仅比较有无及后续翻页结果。[独立复算脚本](../../field/report/crosscheck.mjs)','')
 }
 out.push('## 升档与返工信号','',k.effort+' [相邻档位对照](effort.csv)','',k.weak+(d.issues.length?' 一份代码可能有多个问题，不能将它们相加当作失败提交数。':''),'')
 if(!pilot){
  out.push(effortUsage(d),'',
   '| 同系列低档到高档 | Low 中位秒 | High 中位秒 | 时间倍数 | 输出用量倍数 | 全部达标 |',
   '| --- | ---: | ---: | ---: | ---: | ---: |')
  for(const b of d.byFamily){
   const get=e=>d.matrix.find(q=>q.name===b.name&&q.effort===e).all
   const lo=get('low'),hi=get('high')
   out.push('| '+[b.name,n(lo.time.median),n(hi.time.median),n(hi.time.median/lo.time.median,2),n(hi.outputTokens.median/lo.outputTokens.median,2),lo.complete+'/6 → '+hi.complete+'/6'].join(' | ')+' |')
  }
  out.push('','上表比较各系列共有的 Low 和 High。倍数由 High 的六次中位数除以 Low 的六次中位数得出。没有对不同任务的难度或各工具的缓存策略做调整。','')
 }
 const signals=rows.filter(r=>r.signals.length)
 if(signals.length){
  out.push('有 '+signals.length+' 个会话记录过工具异常信号。开发用时保留原始记录，不能把事件间隔全部视为断线时长。','')
  for(const r of signals)out.push('- ['+nameOf(r)+' · '+label[r.task]+' · 第 '+r.n+' 次](../../runs/field-130/submissions/'+r.id+'/events.jsonl)　'+r.signals.map(x=>x.category+'，'+(x.nextMS==null?'无后续事件':'到下一条事件 '+n(x.nextMS/1000)+' 秒')).join(' / ')+'。'+(r.submitted?'同一会话完成提交。':'未取得合规提交。'))
  out.push('')
 }
 if(d.issues.length){
  out.push('| 工单 | 失败信号 | 涉及开发次数 | 首个定位样本 |','| --- | --- | ---: | --- |')
  for(const x of d.issues.slice(0,12))out.push('| '+[label[x.task],safeMD(x.reason),x.ids.length,'['+x.ids[0]+'](../../runs/field-130/submissions/'+x.ids[0]+'/)'].join(' | ')+' |')
  out.push('')
 }
 if(d.diagnostic){
  out.push('<a id="regression-tests"></a>','','## 新增测试复核 · 探索性结果','',diagnosticText(d),'',diagnosticSummary(d),'',
   '| 工单 | 回归行为 | 稳定检出 | 触发未检出 | 未触发 | 无可见偏差 | 待查或不可判定 |',
   '| --- | --- | ---: | ---: | ---: | ---: | ---: |')
  for(const r of d.diagnostic.groups)out.push('| '+[label[r.task],r.name,r.caught,r.missed,r.untouched,r.unchanged,r.unknown].join(' | ')+' |')
  out.push('','跳过旧测试。对照与每个变体各运行三次，三次均观察到偏差且有共同失败测试和断言行才算检出。未触发也可能是直接测试内部方法造成。共 '+d.diagnostic.runs+' 次提交测试执行、'+d.diagnostic.controls+' 次手写正例执行。[逐条断言](tests.csv) · [完整方法](../../field/diagnostic/README.md)','')
  if(!pilot)out.push('原脚本写入结果后，因 JSON 省略空的原因字段而未通过内存对象比较。保留冻结代码与全部记录。使用 `node field/check-diagnostic.mjs` 独立复算，汇总与原文件逐字节一致。[复核入口与说明](../../field/README.md#复核新增测试的三次结果)','')
  const studies=examplesOfMiss(d)
  if(studies.length){
   out.push('### 从测试源码看漏检','')
   for(const study of studies)out.push('**'+study.title+'。** '+study.explanation+' [阅读测试](../../runs/field-130/submissions/'+study.id+'/files/'+study.file+'.txt#L'+study.line+') · [三次原始记录](../../runs/field-diagnostics/'+study.id+'/)','')
   out.push('**怎样补测试。** [作品对照](../../field/diagnostic/works_fixture_test.go.txt#L30)让两条视频和一张照片同时命中，少了照片就从三条变成两条。[通知对照](../../field/diagnostic/relay_fixture_test.go.txt#L30)核对两家商户同号消息的实际回调次数。这两个手写对照在相应变更下各三次都触发断言，未修改模型交付。','',
    '以下命令只读取已封存的记录。[对照复核方法](../../field/README.md#两个可以直接对照的案例)','',
    '```sh',...studies.flatMap(s=>['bash field/local.sh inspect '+s.id+' diagnostic '+s.variant,'bash field/local.sh inspect ref-'+s.file.split('/')[0]+' diagnostic '+s.variant]),'```','')
  }
  out.push('### 每档有几份测试检出了该题全部四种回归','',
   '每题分母为正常对照可复核的份数。下表按原档位顺序列出。时间来自未改动的原始开发记录，补充实验的执行时间单独记录。','',
   '| 档位 | 作品四种均检出 | 通知四种均检出 | 两题开发中位秒 |',
   '| --- | ---: | ---: | ---: |')
  for(const {profile:p,works:w,relay:r} of diagnosticProfiles(d)){
   out.push('| '+['['+nameOf(p)+'](#'+p.id+')',w.all+'/'+w.valid,r.all+'/'+r.valid,n(p.all.time.median)].join(' | ')+' |')
  }
  out.push('')
  if(diagnosticTime(d))out.push(diagnosticTime(d)+'该比较在试跑后才增加，不能当成预先设定的交付门槛。','')
  if(d.diagnostic.unresolved.length){
   out.push('### 哪些变更没有足够证据','',
    '只列正常对照不稳、结论不一致或缺少有效观测的项。触发次数未知显示为横线。这里的“通过”和“失败”是改动副本后的测试结果，不改变原始交付判定。','',
    '| 交付记录 | 回归 | 三次触发次数 | 三次测试结果 |','| --- | --- | --- | --- |')
   for(const z of d.diagnostic.unresolved){
    out.push('| ['+z.id+'](../../runs/field-diagnostics/'+z.id+'/) | '+z.name+' | '+(z.applied?.map(v=>v??'—').join(' / ')??'—')+' | '+(z.outcomes.join(' / ')||'未执行')+' |')
   }
   out.push('','例如 [Neon Low 通知第 2 次](../../runs/field-130/submissions/neon-low-relay-2/files/relay/relay_test.go.txt#L139) 在三轮中都出现了提前重试，只有第三轮触发了第 139 行的时间断言。[查看复核命令](../../field/README.md#复核新增测试的三次结果)','')
   if(d.diagnostic.unresolved.some(z=>z.id==='neon-high-relay-2'&&z.variant==='collision'&&z.outcomes.every(v=>v==='超时'))){
    out.push('[Neon High 通知第 2 次](../../runs/field-130/submissions/neon-high-relay-2/files/relay/run_test.go.txt#L479) 的取消测试等到四次回调启动才发出取消。在跨商户同号漏投的副本里，六家商户使用同一个 ID，余下回调被跳过，三轮都在这里超时。此前虽已有断言报错，仍缺少完整结束记录，故列待复核。','')
   }
   if(d.diagnostic.unresolved.some(z=>z.id==='carbon-low-relay-2'&&z.variant==='collision'&&z.outcomes.every(v=>v==='超时'))){
    out.push('[Carbon Low 通知第 2 次](../../runs/field-130/submissions/carbon-low-relay-2/files/relay/relay_test.go.txt#L437) 在相同变更下也等待四个回调启动，三次超时。建议给“等待启动”这一步设置本地时限并输出已观察到的商户，避免测试卡到整套用例超时。','')
   }
   if(d.diagnostic.unresolved.some(z=>z.id==='neon-xhigh-works-3'&&z.variant==='union'&&z.outcomes.every(v=>v==='运行异常'))){
    out.push('[Neon XHigh 作品第 3 次](../../runs/field-130/submissions/neon-xhigh-works-3/files/works/filter_test.go.txt#L955) 已经输出多类型结果不全的断言失败，但并发测试继续读取空列表的第二项，导致进程异常结束。缺少完整观测，不能算作稳定检出或漏检。','')
   }
  }
 }
 out.push('## 代码改动与阅读范围','',
  sharedScope(d)+'实现变动是新增行与删除行之和，测试为新增行，分别取中位数。原文件按行计算最长公共子序列。','',
  '| 模型 | 作品份数 | 通知份数 | 作品实现变动 | 作品新增测试 | 通知实现变动 | 通知新增测试 |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: |')
 for(const row of familyFootprint(d))out.push('| '+row.join(' | ')+' |')
 out.push('','本次 '+t.vet+'/'+t.n+' 份通过 go vet。改动规模可用于安排阅读顺序，无法直接换算人工评审时间。原生 CLI 的用量字段不同，不换算费用。[作品失败请求](regressions.csv)'+(per.works.complete===per.works.n?'在本次实测中仅有表头。':''),'',
  '## 校准和试跑','',
  '9 份对照在 '+m.controls+' 个独立容器运行。双商户故障时，分商户参考实现五轮健康 P95 中位 '+n(cal[0].dual.median)+' 毫秒，串行修正版 '+n(cal[1].dual.median)+' 毫秒。串行版虽达到功能和可靠性要求，性能达标为 '+cal[1].wins+'/5。','',
  '4 档试跑包含 24 次开发，作品 '+m.gate.works.full+'/12、通知 '+m.gate.relay.full+'/12 全部达标。'+(pilot?'其余 90 次待执行。':'这 24 次直接并入全量，不重复计数。')+' [试跑记录](../../runs/field-130/pilot.json) · [对照数据](../../runs/field-calibration.json)','',
  '## 证据范围','',
  '- 使用 '+m.cli.codex.version+' 和 agy '+m.cli.agy.version+'。工具回传了 '+rows.filter(r=>r.observed.length).length+' 次型号信息，其他按请求记录。每个工具最多三个并发开发。','- 实际完成 '+m.queries+' 个作品查询，通知共 '+m.loads+' 轮负载。'+m.containers+' 个独立验收容器均有创建、限制和清理记录，模型开发期间不做负载测量。','- 两道题均为本机模拟。实际回调与业务程序同进程，外部评分器独立复核记录。未测生产网络、跨进程持久化或真实数据库，也不对人工作出的代码审查结论作推断。',
  '- [冻结输入](../../runs/field-130/inputs.json) SHA-256 为 `'+m.config+'`。全部提交和验收记录的路径摘要为 `'+m.evidence+'`。','',
  '## 每份源码与运行记录','',
  '以下链接指向每次独立开发。源码变更以 .go.txt 保存，未改部分见[作品服务](../../field/tasks/works/)与[通知服务](../../field/tasks/relay/)。独立验收记录以压缩 JSON 保存。')
 for(const p of matrix){
  out.push('','<a id="'+p.id+'"></a>','', '### '+nameOf(p),'',
   '| 工单 | 次序 | 秒 | 改动文件 / 新增测试行 | 全部达标 | 原始证据 |','| --- | ---: | ---: | ---: | --- | --- |')
  for(const task of tasks)for(const r of rows.filter(r=>r.profile===p.id&&r.task===task).sort((a,b)=>a.n-b.n)){
   const loc='../../runs/field-130/'
   out.push('| '+[label[task],r.n,n(r.seconds),r.changed.files+' / '+r.changed.testLines,r.complete?'通过':safeMD(r.reasons.slice(0,2).join('、')),
    '[提交]('+loc+'submissions/'+r.id+'/)'+(r.submitted?' · [验收]('+loc+'evaluations/'+r.id+'/)':'')].join(' | ')+' |')
  }
 }
 return out.join('\n')+'\n'
}
