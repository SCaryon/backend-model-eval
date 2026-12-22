import {labels} from './data.mjs'
const yes=x=>x==null?'':x?'通过':'未通过'
const list=x=>x.join(' / ')
export const csv=(headers,rows)=>{
 const cell=v=>{
  const s=String(v??'')
  const text=typeof v==='string'&&/^[=+@\-\t\r]/.test(s)?"'"+s:s
  return '"'+text.replaceAll('"','""')+'"'
 }
 return '\uFEFF'+[headers,...rows].map(row=>{
  if(row.length!==headers.length)throw Error('invalid table width')
  return row.map(cell).join(',')
 }).join('\r\n')+'\r\n'
}
export function tables(d){
 const identity=['工单','请求档位','独立开发序号','匿名号','提交目录']
 const fields=r=>[r.ticket,r.label,r.n,r.id,r.job]
 const loadCols=['轮次','种子','本轮达标','未通过原因','内存峰值 KiB','P99 微秒','页每秒','总页数','读微秒','写微秒','预期摘要']
 const loadRow=(x,i)=>[i+1,x.seed,yes(x.pass),list(x.reasons),x.rssKiB,x.p99us,x.pagesSec,x.pages,x.readUs,x.writeUs,x.oracle]
 return {
 'metrics.csv':csv(['档位','独立开发数','五轮完整测量份数','每秒页数中位','P99 毫秒中位','RSS MiB 中位','负载达标轮数'],
 d.sections[1].groups.map(g=>[g.label,g.n,g.trials.filter(r=>r.load.measured===5).length,g.typical.speed,g.typical.p99,g.typical.rss,g.load.wins])),
 'trials.csv':csv([...identity,'请求型号','CLI 回传型号','CLI 版本','开始 UTC','结束 UTC','开发秒','输入 token','缓存输入 token','输出 token','推理输出 token','提交合规','业务构建','自测','新增通过测试数','三轮业务','历史回归','竞态版','功能通过','完整交付','判定说明','移植对照','检出数','go vet','改动文件','运行容器数','提交与验收摘要'],
 d.rows.map(r=>[...fields(r),r.request,list(r.observed)||'未回传',d.cli,r.started,r.ended,r.seconds,r.usage.input_tokens,r.usage.cached_input_tokens,r.usage.output_tokens,r.usage.reasoning_output_tokens,
  yes(r.submitted),yes(r.built),yes(r.self),r.added.length,list(r.main.map(yes)),yes(r.guard),yes(r.race),yes(r.functional),yes(r.ready),r.reason,yes(r.quality),r.detected,yes(r.vet),list(r.changed),r.runs,r.proof])),
 'tests.csv':csv([...identity,'回退编号','业务行为','正常对照','判定','三轮触发次数','三轮结果','检出测试','断言位置'],
 d.rows.flatMap(r=>r.probes.map(p=>[...fields(r),p.variant,p.name,list(r.control),labels[p.state],list(p.hits),list(p.results),p.test,p.line]))),
 'pairs.csv':csv(['工单','推理档','旧档','新档','功能份数差','完整交付份数差','全检出份数差','检出项数差','新旧开发中位秒比'],
 d.sections.flatMap(s=>s.pairs.map(p=>[s.ticket,p.effort,p.from,p.to,p.functional,p.delivery,p.all,p.hits,p.devRatio.toFixed(3)]))),
 'failures.csv':csv([...identity,'三轮稳定首错','规则','场景','操作','步骤说明','第 1 轮','第 2 轮','第 3 轮'],
 d.rows.flatMap(r=>r.issues.map(x=>[...fields(r),x.id,x.group,x.scene,x.action,x.note,...x.mismatch]))),
 'load.csv':csv([...identity,...loadCols],d.rows.flatMap(r=>r.loads.map((x,i)=>[...fields(r),...loadRow(x,i)]))),
 'baselines.csv':csv(['对照',...loadCols],d.baselines.flatMap(b=>b.loads.map((x,i)=>[b.id,...loadRow(x,i)]))),
 'summary.csv':csv(['工单','档位','提交','功能','完整交付','测试有效','四项全检出','检出项目','可评分项目','开发中位秒数','负载轮数','有完整测量','负载达标','内存耗尽','超时'],
 d.sections.flatMap(s=>s.groups.map(p=>[s.ticket,p.label,p.submitted,p.functional,p.delivered,p.valid,p.complete,p.hits,p.possible,p.dev,p.load.rounds,p.load.measured,p.load.wins,p.load.oom,p.load.timeout])))
 }
}
