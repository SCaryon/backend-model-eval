import {names,tasks} from '../lib.mjs'
import {download,folder,tag,dec,yes,phaseName} from './data.mjs'
import {comparison,stories,contrast,delta,fold,observation} from './insights.mjs'
import {replay} from './replay.mjs'

export const sample=(k,n)=>n?k+'/'+n:'—'
export const display=d=>d.phase==='pilot'?'校准后试跑':d.decision.allowed.length?'正式结果':'试跑后结项'
export const action=x=>({expand:'扩量',hold:'暂停扩量',pending:'待复核'})[x]
export const headline=d=>{
 const p=d.total.primary,n=d.total.n
 if(p===n)return '两道工单的主交付均已封顶'
 if(!p)return '两道工单均未取得合格交付'
 const a=tasks.filter(t=>d.byTask[t].total.primary===d.byTask[t].total.n)
 if(a.length&&p===d.byTask[a[0]].total.n)return names[a[0]]+'全部通过，另一题均未通过'
 if(a.length)return names[a[0]]+'全部通过，另一题出现交付差异'
 return '两道工单均出现交付差异'
}
export function selection(part){
 const one=part.quick,two=part.thorough
 if(!one)return '暂时没有档位能三次都同时通过主交付和竞态验收。'
 const a='三次都通过主交付与竞态验收的档位中，'+one.label+' 的开发中位用时最短，为 '+dec(one.median)+' 秒。'
 if(!two)return a+'若再要求三份测试都能检出四种回归，目前没有档位满足。'
 if(one.profile===two.profile)return a+'这三份测试也都稳定检出了四种回归。'
 return a+'若另要求每份测试都检出四种回归，符合条件的最快档位是 '+two.label+'，中位 '+dec(two.median)+' 秒。'
}
export function overview(d){
 if(d.decision&&!d.decision.allowed.length)return '原计划最多覆盖 19 档，本轮实测 4 档，完成 24 次独立开发。两道题都按协议停止，未追加其余 15 档的 90 次开发。'
 const state=tasks.map(t=>names[t]+' · '+action(d.byTask[t].run.action)).join('，')
 return d.tiers+' 个实际参评档位，'+d.total.n+' 次独立开发，主交付 '+sample(d.total.primary,d.total.n)+'。'+state+'。'
}
export function coverageNote(part){
 const min=Math.min(...part.detail.map(v=>v.caught))
 const keys=part.detail.filter(v=>v.caught===min).map(v=>v.name)
 if(!part.total.valid)return '移植对照均无效，无法统计稳定检出。'
 if(keys.length===4)return '四种回退的稳定检出数相同，每种均为 '+sample(min,part.total.valid)+'。'
 return keys.join('、')+'的稳定检出数最低，为 '+sample(min,part.total.valid)+'。'
}
export const sourceURI=r=>folder+'/runs/repair-140/submissions/'+r.id
export function markdown(d){
 const t=d.total,low=d.anchorsOnly.low,high=d.anchorsOnly.high
 const examples=stories(d),events=replay(d)
 const out=['# 后端排障实测 · v'+d.version,'',
  d.date+'　·　'+display(d)+'　·　[下载交互版、PDF 和完整包]('+download+')　·　[复核方法](../../repair/README.md)　·　[冻结协议](../../repair/protocol.md)','',
  '**'+headline(d)+'。** '+overview(d),'',
  '| 工单 | 参评档位 | 主交付 | 同时通过竞态验收 | 四种回归均检出 | 对照有效 / 全部 |',
  '| --- | ---: | ---: | ---: | ---: | ---: |']
 for(const p of Object.values(d.byTask)){
  const z=p.total
  out.push('| ['+p.name+'](../../repair/tasks/'+p.task+'/TASK.md) | '+p.profiles+' | '+sample(z.primary,z.n)+' | '+sample(z.ready,z.n)+' | '+sample(z.allFour,z.valid)+' | '+sample(z.valid,z.n)+' |')
 }
 out.push('','主交付要求合规提交、构建、自测和三轮业务检查均通过。竞态验收在独立程序中运行，发生数据竞争和业务不符分别记录。四种回归均检出只在正常移植对照有效的样本中计算，与主交付分开。','',
  '## 怎么选档位','')
 for(const p of Object.values(d.byTask))out.push('**'+p.name+'**　'+selection(p),'')
 out.push('每档每题只有三份，每次独立编写。用时包括工具等待、代码修改和自测。上述条件筛选只帮助选择日常开发工具，不据此推算长期可靠性或费用。','',
  '## 试跑与扩量决定','',
  '| 工单 | Low 主交付 | High 主交付 | 试跑合计 | 后续开发 | 决定 |',
  '| --- | ---: | ---: | ---: | ---: | --- |')
 for(const p of Object.values(d.byTask))out.push('| '+p.name+' | '+p.gate.low+'/6 | '+p.gate.high+'/6 | '+p.gate.passed+'/12 | '+p.extended.n+' | '+action(p.run.action)+' |')
 out.push('')
 for(const p of Object.values(d.byTask))out.push('**'+p.name+'**　'+p.run.reason+(p.run.example?' [核对样本](#'+p.run.example+')':''),'')
 out.push('每题先试跑 12 次，只有获准扩量的题目才追加 45 次。每份提交只计算一次。未参与的组合没有成绩，不能从这四个试跑档推断其他档位的能力。','',
  '只看两题共有的四个试跑档，Low 检出了全部四项的有 '+sample(low.allFour,low.valid)+'，High 为 '+sample(high.allFour,high.valid)+'。两组均含 GPT-6.3 Astra、Gemini 4 Neon，按相同任务和开发次数比较。','',
  '[试跑证据](../../runs/repair-140/pilot.json)'+(d.decision?' · [扩量依据](../../runs/repair-140/expansion.json)':'')+' · [逐次开发](attempts.csv) · [档位汇总](comparison.csv) · [业务检查](checks.csv) · [新增测试](regressions.csv) · [升档差异](effort.csv)','',
  '## 同题升档的变化','',...comparison(d).flatMap(s=>[s,'']),
  '| 工单 | 系列 | Low 中位秒 | High 中位秒 | 用时比 | 输出比 | 主交付份数变化 | 四项检出份数变化 | 实现行变化 | 测试行变化 |',
  '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |')
 for(const r of d.direct)out.push('| '+[names[r.task],r.name,dec(r.from),dec(r.to),fold(r.time),fold(r.output),delta(r.primary),delta(r.quality),delta(r.impl),delta(r.tests)].join(' | ')+' |')
 out.push('','用时和输出按 High 中位数除以 Low 中位数。移植对照不足三份时不比较四项检出差值。完整表包括实现和测试行数变化。','')
 for(const task of tasks){
  const p=d.byTask[task]
  out.push('## '+p.name,'',observation(d,task),'',
   '| 模型与档位 | 主交付 | 竞态版通过 | 两项均过 | 四项检出 / 有效 | 开发中位秒 | 实现改动行 | 新增测试行 |',
   '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |')
  for(const g of d.groups.filter(x=>x.task===task)){
   out.push('| ['+g.label+'](#'+g.ids[0]+') | '+g.primary+'/3 | '+g.race+'/3 | '+g.ready+'/3 | '+sample(g.allFour,g.valid)+' | '+dec(g.median)+' | '+(g.lines??'—')+' | '+(g.testLines??'—')+' |')
  }
  out.push('','实现变动行数为新增和删除之和，新增测试单独计算。按合规提交取中位数，不能换算为人工评审时长。','',
   '### 从现场记录复核','',
   '初始工程与手写参考修复均取自第一轮普通验收的实际输出。最后一列仅统计第一轮有观测的模型提交，不代替三轮主交付。','',
   '| 检查点 | 事件 | 初始工程 | 参考修复 | 模型符合 / 有观测 |','| --- | --- | --- | --- | ---: |')
  for(const x of events[task])out.push('| '+[x.id,x.name,x.before,x.after,sample(x.ok,x.n)].join(' | ')+' |')
  out.push('','### 业务检查','',
   '| 分组 | 三轮有观测 | 至少一轮不符 | 每轮均有不符 | 各轮检查点总数 |','| --- | ---: | ---: | ---: | ---: |')
  for(const g of p.checks)out.push('| '+g.name+' | '+g.measured+' | '+g.failed+' | '+g.all+' | '+g.checks+' |')
  out.push('','同一份提交可在多个分组出现。进程异常或缺少完整观测会影响主交付，不直接视为某一项业务错误。','',
   '### 回归测试','',coverageNote(p),'',
   '| 模拟回退 | 稳定检出 | 触发未检出 | 未触发 | 待复核 | 正常对照不稳 | 无法移植或无提交 |',
   '| --- | ---: | ---: | ---: | ---: | ---: | ---: |')
  for(const v of p.detail)out.push('| '+v.name+' | '+[v.caught,v.missed,v.untouched,v.review,v.control,v.unavailable+v.missing].join(' | ')+' |')
  out.push('','稳定检出须连续三次实际触发变更，并在同一测试的相同源码行留下失败证据。未触发和触发后仍通过分列。异常、超时、信号不一致均按规则另列。','')
  const c=contrast(d,task),x=examples[task]
  out.push(c.line+'主交付和竞态均通过、但测试未检出全部四项的有效提交有 '+c.readyOther+' 份。','')
  if(x.samples.length){
   const [name,n]=x.location.split(':')
   out.push('**查看“'+x.name+'”的移植证据**　同档位的两次独立开发。','',
    x.note+' [查看第 2 份测试]('+tag+'/runs/repair-140/submissions/'+x.samples[1].id+'/files/'+name+'.txt#L'+n+')','')
   for(const a of x.samples)out.push('- ['+a.name+'](#'+a.id+')　'+a.label+'。三轮触发 '+a.hits.map(n=>n??'—').join(' / ')+' 次。'+(a.line?'断言位于 `'+a.line+'`。':'测试结果为 '+a.results.join('、')+'。'))
   out.push('')
  }
 }
 out.push('## 样本和可复核性','',
  '两套原生 CLI 分别为 '+d.cli.codex.version+' 和 agy '+d.cli.agy.version+'。Gemini 的 '+t.observed+' 次开发有型号回传，Codex 的 '+(t.n-t.observed)+' 次仅按请求记录。合规提交有 '+t.submitted+' 份，按全部变动文件计算共 '+d.uniques+' 组不同内容。go vet 通过 '+sample(t.vet,t.n)+'。','',
  '共运行 '+d.controls.boxes+' 个校准容器和 '+d.boxes+' 个样本验收容器，其中 '+t.transfers+' 次检查测试移植结果。普通验收完成 '+t.rounds+' 轮，'+t.passedRounds+' 轮通过。发现 '+t.races+' 份运行记录中有数据竞争报告。检测只能覆盖已执行路径。','',
  '冻结输入 SHA-256 为 `'+d.config+'`。样本证据根摘要为 `'+d.root+'`。轻量版保留全部提交、结果与证据清单，复核完整原始观测请在 ZIP 根目录运行 `bash repair/local.sh full`。','',
  '## 逐份交付','',
  '点击会话名查看提交目录。断言链接指向稳定检出的测试行。完整包按会话保存原始构建、测试、业务检查与竞态输出。','')
 for(const g of d.groups){
  for(const id of g.ids){
   const r=d.rows.find(r=>r.id===id)
   const evidence=r.variants.filter(v=>v.line).map(v=>{
    const [file,line]=v.line.split(':')
    return '['+v.name+']('+tag+'/runs/repair-140/submissions/'+id+'/files/'+file+'.txt#L'+line+')'
   })
   out.push('<a id="'+id+'"></a>','',
    '**['+id+']('+sourceURI(r)+')**　'+names[r.task]+' · '+phaseName(r.phase)+' · '+dec(r.elapsed)+' 秒 · 主交付'+yes(r.primary)+' · 竞态版'+r.race+' · 四类检出 '+(r.valid?r.caught+'/4':'无有效对照'),
    '',...(r.reason?['主交付首项问题为 '+r.reason+'。','']:[]),...(evidence.length?['核对断言　'+evidence.join(' · '),'']:[]))
  }
 }
 return out.join('\n').trimEnd()+'\n'
}
