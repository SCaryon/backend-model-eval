import {labels} from './data.mjs'
const yes=x=>x==null?'':x?'通过':'未通过'
const list=x=>x.join(' / ')
export const csv=(headers,rows)=>{
 const cell=v=>{
  const s=String(v??'')
  const text=typeof v==='string'&&/^[=+@\-\t\r]/.test(s)?"'"+s:s
  return '"'+text.replaceAll('"','""')+'"'
 }
 return '\uFEFF'+[headers,...rows].map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n'
}
export function tables(d){
 const identity=['匿名号','请求档位','独立开发序号','提交目录']
 const identityFor=r=>[r.id,r.label,r.n,r.job]
 return {
 'implementation.csv':csv(['提交目录','冲突判断位置','存档恢复数据位置','保留无关操作的报错行','整理后撤销的报错行','是否同一测试同一报错行'],
 d.review.samples.map(s=>[s.job,s.revision,s.stored,s.first,s.second,s.shared?'是':'否'])),
 'trials.csv':csv([...identity,'请求型号','CLI 回传型号','CLI 版本','开发开始 UTC','开发结束 UTC','开发秒数','输入 token','输出 token','提交合规','业务构建','自测','新增通过测试数','三轮业务','历史回归','竞态版','完整交付','首个结果','移植对照','检出数','go vet','实现包','改动文件','运行容器数','提交和验收记录摘要'],
 d.rows.map(r=>[...identityFor(r),r.request,list(r.observed)||'未回传',d.cli,r.started,r.ended,r.seconds,r.usage.input_tokens,r.usage.output_tokens,
  yes(r.submitted),yes(r.built),yes(r.self),r.added.length,list(r.main.map(yes)),yes(r.guard),yes(r.race),yes(r.ready),r.reason,yes(r.quality),r.detected,yes(r.vet),list(r.packages),list(r.changed),r.runs,r.proof])),
 'tests.csv':csv([...identity,'回退编号','业务行为','正常对照','判定','三轮触发次数','三轮结果','检出测试','断言位置'],
 d.rows.flatMap(r=>r.probes.map(p=>[...identityFor(r),p.variant,p.name,list(r.control),labels[p.state],list(p.hits),list(p.results),p.test,p.line]))),
 'pairs.csv':csv(['推理档','旧档','新档','完整交付差（新减旧）','四项全检出份数差','检出项数差','新旧开发中位秒比'],
 d.pairs.map(p=>[p.effort,p.from,p.to,p.difference,p.full,p.hits,p.ratio.toFixed(3)])),
 'failures.csv':csv([...identity,'三轮稳定首错','规则','场景','步骤','操作','步骤说明','第 1 轮','第 2 轮','第 3 轮'],
 d.rows.flatMap(r=>r.issues.map(x=>[...identityFor(r),x.id,x.group,x.scene,list(x.steps),x.action,x.note,...x.mismatch]))),
 'retained.csv':csv(['常规工单','名称','检出项','上版样本数','有效样本','全检出','分项检出'],
 d.history.map(x=>[x.code,x.name,list(x.variants),x.total,x.valid,x.perfect,list(x.caught)]))
 }
}
