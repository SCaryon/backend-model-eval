import {probeLabels,yes,dec,more,labels} from './data.mjs'
const quote=x=>{
 if(x==null)return ''
 let s=String(x)
 if(typeof x==='string'&&/^\s*[=@+\-]/.test(s)&&!/^-\d+(\.\d+)?$/.test(s))s="'"+s
 return /[,"\n\r]/.test(s)?'"'+s.replaceAll('"','""')+'"':s
}
export function csv(head,rows){
 if(new Set(head).size!==head.length||rows.some(r=>r.length!==head.length))throw Error('invalid layout '+head.join(' '))
 return '\ufeff'+[head,...rows].map(row=>row.map(quote).join(',')).join('\r\n')+'\r\n'
}
const identity=['提交编号','工具','模型','档位','独立开发序号']
const id=r=>[r.id,r.tool,r.name,r.effort,r.n]
export const glossary={comparison:'四档交付',attempts:'开发记录',effort:'同系列升档',checks:'业务场景',regressions:'六项纠错前后',extension:'旧题复测',controls:'校准结果',cursors:'续页记录复核',neighbors:'相邻回退诊断'}
export function tables(d){
 const comparison=csv(['工具','模型','档位','开发份数','合规提交','主交付通过','竞态版通过','报告数据竞争','交付和竞态通过','修正后移植有效','修正后六项全检出','交付竞态及六项全通过','修正后稳定检出项数','移植项数','开发中位秒','最少秒','最多秒','实现改动行中位数','新增测试行中位数','输出量中位数','输出量样本数','回传型号份数','原移植对照有效份数','原稳定检出项数','追加旧端格式通过','追加新端格式通过','追加两项均通过','探索检出数','探索判定数'],
 d.profiles.map(g=>[g.tool,g.name,g.effort,g.n,g.submitted,g.primary,g.race,g.alarms,g.ready,g.valid,g.all,g.both,g.caught,g.judged,g.seconds,g.min,g.max,g.lines,g.tests,g.output,g.usageN,g.observed,g.initial,g.firstCount,g.classic,g.modern,g.clean,g.near,g.neighborN]))
 const attempts=csv([...identity,'请求型号','回传型号','CLI 版本','开始 UTC','结束 UTC','开发秒','提交','构建','历史与新增测试','新增通过测试数','go vet','通过轮数','主交付','竞态版','交付和竞态','移植有效','稳定检出项数','交付竞态及六项全通过','实现增加行','实现删除行','实现改动行','新增测试行','输出量','首次问题','三轮重复检查点','容器数','改动文件','源码清单摘要','提交及验收摘要'],
 d.rows.map(r=>[...id(r),r.model,r.observed.join('|')||'仅按请求',r.cli,r.start,r.end,r.seconds,yes(r.submitted),yes(r.built),yes(r.self),r.addedTests.length,yes(r.vet),r.wins,yes(r.primary),r.race,yes(r.ready),yes(r.valid),r.caught,yes(r.both),r.added,r.deleted,r.lines,r.tests,r.output,r.problem,r.recurring.join('|'),r.runs,r.files.map(f=>f.path).join('|'),r.source,r.digest]))
 const effort=csv(['模型','每档开发份数','Low 交付与竞态通过','High 交付与竞态通过','High 减 Low 份数','Low 稳定检出','High 稳定检出','High 减 Low 检出数','Low 开发中位秒','High 开发中位秒','开发秒比 High 除 Low','Low 输出量中位数','High 输出量中位数','输出量比 High 除 Low','Low 实现改动行中位数','High 实现改动行中位数','Low 测试行中位数','High 测试行中位数'],
 d.pairs.map(p=>[p.name,p.low.n,p.low.ready,p.high.ready,p.diff,p.low.caught,p.high.caught,p.testDiff,p.low.seconds,p.high.seconds,dec(p.seconds,4),p.low.output,p.high.output,dec(p.output,4),p.low.lines,p.high.lines,p.low.tests,p.high.tests]))
 const checks=csv([...identity,'分组','业务场景','第 1 轮','第 2 轮','第 3 轮','三轮均通过','三轮检查点','三轮观测数','各轮不符项','竞态版不符项','重复出现的检查点','首个普通不符'],
 d.rows.flatMap(r=>r.groups.map(g=>[...id(r),g.key,g.name,...[0,1,2].map(i=>yes(g.trials[i])),yes(g.stable),g.checks,g.n,g.errors.join('|'),g.race,
 r.recurring.filter(k=>k.startsWith(g.key+'-')).join('|'),r.rounds.flatMap(t=>t.issues).find(x=>x.group===g.key)?.errors?.[0]])))
 const regressions=csv([...identity,'单项回退','行为','修正后判定','三轮触发数','变更结果','修正后对照','定位测试','证据行','原判定','原对照','原触发数','原变更结果','原证据行'],
 d.rows.flatMap(r=>r.diagnoses.map((t,i)=>[...id(r),t.variant,t.name,probeLabels[t.state],t.hits.map(v=>v??'未知').join('|'),t.results.join('|'),r.controls.join('|'),t.test,t.line,probeLabels[r.initial.rows[i].state],r.initial.control.join('|'),r.initial.rows[i].hits.join('|'),r.initial.rows[i].results.join('|'),r.initial.rows[i].line])))
 const cursors=csv([...identity,'追加记录','格式','三轮检查','竞态版','本项达标','两项都过','重复不符位置','补充容器数每份','补充原始摘要'],
 d.rows.flatMap(r=>r.cursors.map(c=>[...id(r),r.followup.id,c.key==='classic'?'p1 相册不是字符串':'p2 缺少 Base',c.trials.map(yes).join('|'),yes(c.race),yes(c.ok),yes(r.clean),r.followup.recurring.filter(k=>k.startsWith(c.key)).join('|'),r.followup.runs,r.followup.digest])))
 const neighbors=csv([...identity,'主题','单项回退','行为','判定','三轮触发数','三轮变更结果','正常对照','定位测试','证据行'],
 d.rows.flatMap(r=>r.near.map(t=>[...id(r),labels[more[t.variant][0]],t.variant,t.name,probeLabels[t.state],t.hits.map(v=>v??'未知').join('|'),t.results.join('|'),r.controls.join('|'),t.test,t.line])))
 const extension=csv(['原提交','复测编号','旧题','模型档位','独立开发序号','原交付与竞态','复测三轮均通过','复测竞态版','复测两项通过','三轮普通检查点数','三轮普通观测量','观测单位','竞态观测量','容器数','源码清单摘要','复测记录摘要'],
 d.x.rows.map(r=>[r.id,r.record,r.name,r.label,r.n,yes(r.old),yes(r.primary),r.race,yes(r.ready),r.checks,r.nobs,r.task==='folio'?'读取响应':'状态检查点',r.raceN,r.runs,r.source,r.digest]))
 const controls=csv(['对照编号','工单','预期两项通过','实际两项通过','第 1 轮不符数','第 2 轮不符数','第 3 轮不符数','竞态版','三轮重复检查点','容器数','原始记录清单摘要'],
 d.ctrl.map(r=>[r.id,r.task,yes(r.proper),yes(r.ready),...r.bad,r.race,r.recurring.join('|'),r.runs,r.digest]))
 return Object.fromEntries(Object.entries({comparison,attempts,effort,checks,regressions,extension,controls,cursors,neighbors}).map(([k,v])=>[k+'.csv',v]))
}
