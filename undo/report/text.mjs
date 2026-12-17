import {labels} from './data.mjs'
export const sec=s=>s==null?'—':Math.round(s)+' 秒'
export const fraction=(x,y)=>y?x+'/'+y:'—'
export const signed=n=>n==null?'—':n>0?'+'+n:String(n)
export const check=x=>x==null?'未运行':x?'通过':'未通过'
const code=x=>'`'+x+'`'
const body=(headers,rows)=>[headers,headers.map(()=> '---'),...rows].map(row=>'| '+row.map(x=>String(x).replaceAll('|','\\|').replaceAll('\n',' ')).join(' | ')+' |').join('\n')
export function story(d){
 const t=d.total,flag=d.decision.decision
 const allTie=d.pairs.every(p=>p.difference===0)
 const none=flag==='incomplete'
 const conclusion=none?'部分开发没有形成可比较的结果。':t.delivered===12?'12 份都完成了撤销，两个档位的新旧模型均打平。':
  allTie?'同一推理档下，两代模型的交付份数相同。':'同一推理档下，交付份数出现差异。'
 const short=none?'工具异常待核对':t.delivered===12&&t.complete===12?'四档全部交付，测试也打平':allTie?'两代模型交付持平':'交付份数出现差异'
 const detail=Object.entries(d.decision.repeated).map(([k,v])=>k+' 有 '+v.length+' 份').join('，')
 const gate={
  ceiling:'完整交付达到 10 份以上，按事前门槛判定偏易。本题留作回归用例。若继续测这一类，下一张工单应改变操作之间的依赖关系。',
  floor:'完整交付不超过 2 份，先复查题意、参考实现和失败复现，不直接扩量。',
  promising:'完整交付落在 3 至 9 份，且同一新规则至少有两份独立提交连续三轮失败。可以另拟一张操作关系不同的正式题。',
  inconclusive:'完整交付落在 3 至 9 份，但失败没有稳定集中在同一新规则上。暂不扩量。',
  incomplete:'存在异常调用，不用缺失数据判定题目难度。'
 }[flag]
 const test=t.complete===12?'12 套新增测试都稳定检出了四种预设错误。':t.valid?'正常对照稳定的 '+t.valid+' 套测试中，'+t.complete+' 套检出全部四种回退。':'没有稳定通过正常对照的测试。'
 const differences=d.pairs.map(p=>p.effort+' '+signed(p.difference)).join('，')
 const each=d.probes.filter(x=>x.n&&x.caught<x.n).map(x=>x.name+' '+fraction(x.caught,x.n))
 const cover=each.length?'存在遗漏的行为有'+each.join('、')+'。':''
 const models=t.missingModel===0?'所有请求都有对应的 CLI 型号记录。':'CLI 有 '+t.missingModel+' 次未回传型号。分组按请求档位，无法独立确认服务端实际版本。'
 const why=d.review.pattern+' 份提交都在存档里保留了恢复所需的数据，并用作品最后一次写入的版本判断冲突。题面规定作品后来只要被写过就整单拒绝，因此无需合并同一件作品上不同人的修改。'
 const overlap='“误删后来作品”和“整理后不能撤销”这两种错误，在 '+d.review.shared+'/'+t.n+' 套测试中由同一测试的同一行报错。一个交班示例就能同时覆盖两项。报错行可能是共用助手或子进程出口，不能据此断定底层断言相同。'
 const next='下一轮可以只改变一条规则。B 改了松的标题，后来同事只改标签，撤销时应恢复标题并保留新标签。如果同事后来又改过标题，哪怕最后改回原值，也要整单拒绝。这样只看整件作品的最后写入版本就不够了。'
 return {conclusion,short,gate,test,cover,models,differences,detail,why,overlap,next}
}
export function markdown(d){
 const t=d.total,s=story(d)
 const groups=body(['请求档位','独立交付','可评分测试','四项全检出','稳定检出项','三次开发秒数','中位用时'],
  d.profiles.map(p=>[p.label,fraction(p.delivered,p.n),fraction(p.valid,p.n),fraction(p.complete,p.valid),fraction(p.hits,p.max),p.trials.map(r=>Math.round(r.seconds)).join(' / '),sec(p.dev)]))
 const pairs=body(['档位','交付份数差','全检出份数差','检出项数差','开发中位用时比'],
  d.pairs.map(p=>[p.effort,signed(p.difference),signed(p.full),signed(p.hits),p.ratio.toFixed(2)+' 倍']))
 const probes=body(['要保护的行为','稳定检出','触发却没发现','未走到','待复核'],d.probes.map(p=>[p.name,fraction(p.caught,p.n),p.missed,p.untouched,p.review]))
 const detail=body(['请求档位','次序','完整交付','业务通过轮数','竞态版','四项检出','改动的实现包','证据'],
 d.profiles.flatMap(p=>p.trials.map(r=>[r.label,r.n,check(r.ready),r.main.length?r.main.filter(Boolean).length+'/3':'—',check(r.race),
  r.quality?r.detected+'/4':'不计',r.packages.join('、')||'—','['+r.id.slice(-6)+'](../../runs/undo-170/submissions/'+r.job+'/attempt.json)'])))
 const failures=d.rows.filter(r=>!r.ready)
 const issue=failures.length?failures.map(r=>'- '+r.label+' 第 '+r.n+' 份。'+r.reason+'。'+(r.issues[0]?.mismatch[0]??'')).join('\n'):'每份提交的三轮业务、原测试和新增测试、竞态版均通过，未观察到可复现的业务失败。'
 const misses=d.rows.filter(r=>!r.quality||r.detected<4).map(r=>'- '+r.label+' 第 '+r.n+' 份。'+(r.quality?r.probes.filter(p=>p.state!=='caught').map(p=>p.name+'（'+labels[p.state]+'）').join('、'):'正常对照或移植无效，不计入检出分母')+'。').join('\n')
 return `# 历史操作撤销 · v1.7 第一题校准

**${s.conclusion}** ${s.test}${s.cover}

**难度判断为${d.verdict}。** ${s.gate}${s.detail?'三轮稳定的场景首错中，'+s.detail+'。':''}

[离线交互报告](index.html) · [评测协议](../../undo/protocol.md) · [公开题面](../../undo/tasks/undo/TASK.md) · [当前题库](../../CURRENT.md)

## 两代 Astra 在同档下的差别

${groups}

以下按 GPT-6.3 减 GPT-6.2 计算份数与检出项数。时间是新版除以旧版。各档只有三份独立开发，检出差仅在双方三套测试均有效时计算。

${pairs}

真实调用 Codex CLI 开发，使用本地合成的展览管理数据。${s.models}时间包含读代码、实现和验证，三路交错开发会影响耗时。单题结果不外推为综合能力排序。

## 撤销是否真的生效

1. 松的原标题是“晨”。批次 B 改成“夜”并加兰，之后另一批又加了竹。
2. 整理到第 2 版、换进程后，撤销 B 要产生第 4 版。松恢复“晨”且代数升至 3，兰以代数 2 移除，竹仍在。增量和全量交付都要与独立预期一致。
3. 新增菊，再整理、换进程。重送撤销票仍返回第 4 版在展 2 件的原回执，当前是第 5 版在展 3 件。若兰后来被改过，撤销必须整批失败且不占用新票。

${issue}

12 份都改动了 book、bundle 和 library 三个实现包。改动范围不影响评分。原有功能三轮无回归 ${t.guard}/${t.n}，竞态版通过 ${t.race}/${t.n}，go vet 通过 ${t.vet}/${t.n}。

## 新增测试能发现哪类回退

每套测试在同一个正常对照和四个错误副本上各运行三次。三轮都触发并在同一断言失败才计检出。每份测试每类最多计一次。该项单列，不改变交付结论。

${probes}
${misses?'\n'+misses+'\n':''}
## 为什么打平

${s.why}

${s.overlap}

${s.next}

这是试跑后的[代码与断言复盘](implementation.csv)，不影响判分。上述新规则未试跑。

## 十二份独立开发

${detail}

## 保留的旧题

中断恢复、重放回执继续参加常规评测。上版历史测试按每题四项复算，分别有 40/56、6/12 套全部检出。本次没有重新调用模型开发旧题，也没有把旧成绩混入校准。[精简复算](retained.csv)

## 核验范围

- 在发题前冻结验收规则和 8 组手写对照。两种正确实现均通过，四个错误副本各自稳定失败。先按匿名号评题，固定难度判断后再关联档位。
- 每轮 ${d.meta.checks} 个检查点中，${d.meta.points.guard} 个属于上版回归，${d.meta.points.encoding} 个属于续页编码兼容。合计 ${d.meta.checks-d.meta.points.guard-d.meta.points.encoding} 个撤销及相关流程检查点，${d.meta.restarts} 次换进程。旧行为只作门槛。三轮验收不算三份独立开发。
- ${d.cli}。开发上限 45 分钟，单次独立提交。对照使用 ${d.controlBoxes} 次隔离运行，候选使用 ${d.boxes} 次。容器只在本地处理合成数据。
- 执行 ${code('bash undo/local.sh check')} 复核提交、决策与报告。有本地原始运行记录时，${code('bash undo/local.sh full')} 可离线重新判定。两种命令都不调用模型。

[逐份明细](trials.csv) · [同档比较](pairs.csv) · [检出和断言](tests.csv) · [三轮首错](failures.csv) · [冻结输入](../../runs/undo-170/inputs.json) · [对照](../../runs/undo-170/controls.json) · [匿名结果](../../runs/undo-170/blind.json) · [档位对应](../../runs/undo-170/key.json)
`
}
