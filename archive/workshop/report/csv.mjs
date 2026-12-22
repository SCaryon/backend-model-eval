import {probeLabels,title,phaseName,dec,secondary} from './data.mjs'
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

const yes=x=>x==null?'未测':x?'通过':'未通过'
const identity=['提交编号','工单','批次','工具','模型','档位','开发序号']
const id=r=>[r.id,title(r.task),phaseName(r.phase),r.tool,r.name,r.effort,r.n]
const join=a=>a.join(' | ')
export const glossary={comparison:'按工单与档位汇总',trials:'每次独立开发',pairs:'同题成对比较',tests:'移植回归测试',business:'业务检查明细',gates:'扩量决定',supplement:'换机续传补充复核',recovery:'中断恢复子进程复核'}
export function tables(d){
 const comparison=csv(['工单','批次','模型','档位','开发份数','合规提交','投诉现场通过','投诉现场缺证','历史与新增测试通过','普通验收三轮通过','主交付','竞态版通过','数据竞争报告','完整交付','正常对照有效','八项全检出','稳定检出合计','有效回退项数','相邻检出合计','有效相邻项数','全部检出中位数','相邻检出中位数','相邻种类','触发未检出','未触发','待复核','开发中位秒','输入量中位数','输出量中位数','有输出记录份数','实现改动行中位数','新增测试行中位数','三份提交'],
  d.tiers.map(a=>[title(a.task),phaseName(a.phase),a.name,a.effort,a.n,a.submitted,a.complaint,a.unresolved,a.self,a.ordinary,a.primary,a.racePass,a.alarm,a.ready,a.valid,a.all,a.checks,a.possible,a.near,a.adjacentMax,a.med.caught,a.med.adjacent,secondary(a.task).length,a.status.missed,a.status.untouched,a.status.review,a.med.seconds,a.med.input,a.med.output,a.withOutput,a.med.lines,a.med.tests,join(a.ids)]))
 const trials=csv([...identity,'请求型号','回传型号','CLI 版本','开始 UTC','结束 UTC','开发秒','输入量','输出量','缓存输入 Codex','缓存读取 Gemini','推理输出 Codex','思考量 Gemini','原生用量 JSON','合规提交','业务构建','历史测试','历史与新增测试','通过的新增测试项','go vet','投诉现场','普通通过轮数','主交付','竞态版','数据竞争报告','完整交付','首个未通过环节','三轮重复偏差','移植有效','正常对照三轮','全部检出','原有问题检出','相邻检出','相邻种类','实现增加行','实现删除行','实现改动行','新增测试行','改动文件','容器数','提交及验收摘要'],
  d.rows.map(r=>[...id(r),r.model,join(r.observed)||'仅按请求',r.cli,r.started,r.finished,r.seconds,r.input,r.output,r.usage.cached_input_tokens,r.usage.cache_read_tokens,r.usage.reasoning_output_tokens,r.usage.thinking_tokens,JSON.stringify(r.usage),yes(r.submitted),yes(r.submitted?r.built:null),yes(r.submitted?r.old:null),yes(r.submitted?r.self:null),join(r.added),yes(r.vet),r.unresolved?'缺证':yes(r.complaint),r.wins,yes(r.primary),r.race,r.alarm?1:0,yes(r.ready),r.reason,join(r.recurring),yes(r.submitted?r.valid:null),join(r.control),r.caught,r.original,r.adjacent,secondary(r.task).length,r.add,r.del,r.lines,r.tests,join(r.files),r.runs,r.digest]))
 const pairs=csv(['工单','比较','左侧','右侧','左批次','右批次','左完整交付','右完整交付','交付差','现场差','双方对照均有效','左检出中位数','右检出中位数','检出中位差','相邻中位差','左中位秒','右中位秒','时间倍数','左输出中位数','右输出中位数','输出倍数','实现改动中位差','新增测试行中位差'],
  d.pairs.map(p=>{
   const g=k=>d.tiers.find(x=>x.task===p.task&&x.profile===k),a=g(p.a),b=g(p.b)
   const ratio=x=>x==null?'':dec(x,4)
   return [title(p.task),p.type==='effort'?'升档':'换版',p.left,p.right,...p.phases.map(phaseName),a.ready,b.ready,p.ready,p.complaint,p.complete?1:0,a.med.caught,b.med.caught,p.complete?p.caught:null,p.complete?p.adjacent:null,a.med.seconds,b.med.seconds,ratio(p.duration),a.med.output,b.med.output,ratio(p.output),p.lines,p.tests]
  }))
 const tests=csv([...identity,'回退','类别','行为','判定','触发次数 1','触发次数 2','触发次数 3','移植 1','移植 2','移植 3','正常 1','正常 2','正常 3','测试名','位置','证据前缀'],
  d.rows.flatMap(r=>r.variants.map(v=>[...id(r),v.variant,v.kind,v.name,probeLabels[v.state],...[0,1,2].map(i=>v.hits[i]),...[0,1,2].map(i=>v.results[i]),...[0,1,2].map(i=>r.control[i]),v.test,v.line,r.id+'/probe-'+v.variant+'-'])))
 const business=csv([...identity,'组编号','类别','业务','普通 1','普通 2','普通 3','三轮全通过','三轮偏差数','三轮受阻数','三轮缺失数','三轮重复偏差','各轮问题 JSON','竞态版问题 JSON'],
  d.rows.flatMap(r=>r.groups.map(g=>{
   const pick=issues=>issues.filter(x=>x.group===g.key)
   return [...id(r),g.key,g.kind,g.name,...[0,1,2].map(i=>g.rounds[i]?.state??'未测'),yes(g.ok),g.bad,g.blocked,g.missing,join(r.recurring.filter(x=>x.startsWith(g.key+'-'))),JSON.stringify(r.issues.map(pick)),JSON.stringify(pick(r.raceIssues))]
  })))
 const gates=csv(['工单','试跑数','完整交付','有效对照','扩量','依据','新增开发数','决定时间 UTC','试跑工具异常','各档交付与重复错误 JSON','达标组合 JSON'],
  d.work.map(w=>[title(w.task),w.pilot.n,w.gate.ready,w.gate.valid,w.gate.expand?'是':'否',w.why,w.total.n-w.pilot.n,d.decided,join(w.gate.errors),JSON.stringify(w.gate.by.map(({profile,delivered,witnesses})=>({profile,delivered,witnesses}))),JSON.stringify(w.gate.evidence)]))
 const supplement=csv(['原提交','复核编号','模型与档位','序号','原完整交付','原正常对照','原检出数','复核正常对照','复核检出数','复核相邻检出','正常与合法空白','两代均拒绝回车换行','三轮重复偏差','第一次偏差','第二次偏差','第三次偏差','复核普通轮次通过数','复核竞态版','出现竞态报告','首个偏差样例 JSON','复核移植明细 JSON','复核证据摘要'],
  d.review.rows.map(r=>[r.original,r.id,r.label,r.n,yes(r.beforeReady),join(r.beforeControl),r.before,join(r.control),r.after,r.adjacent,yes(r.validInputs),yes(r.allEdge),join(r.repeated),...r.rounds.map(x=>join(x.positions)),r.passes,yes(r.race),r.alarm?1:0,JSON.stringify(r.examples),JSON.stringify(r.rows),r.digest]))
 const recovery=csv(['原提交','复核编号','模型与档位','批次','序号','原完整交付','复核运行完整交付','原正常对照','复核正常对照','正常对照子进程数','原正常对照失效说明','原检出数','复核检出数','复核相邻检出','原有效且判定与断言行均未变','原有效且子测试名也一致','复核移植明细 JSON','分进程计数 JSON','复核证据摘要'],
  d.recovery.items.map(r=>[r.original,r.id,r.label,phaseName(r.phase),r.n,yes(r.beforeReady),yes(r.afterReady),join(r.beforeControl),join(r.control),join(r.childCounts),r.explanation,r.before,r.after,r.near,r.beforeValid?Number(r.sameDecision):null,r.beforeValid?Number(r.unchanged):null,JSON.stringify(r.rows),JSON.stringify(r.channels),r.digest]))
 return Object.fromEntries(Object.entries({comparison,trials,pairs,tests,business,gates,supplement,recovery}).map(([k,v])=>[k+'.csv',v]))
}
