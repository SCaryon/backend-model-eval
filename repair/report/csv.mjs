import {names,variants} from '../lib.mjs'
import {probeLabels} from '../judge/tests.mjs'
import {phaseName,efforts,yes} from './data.mjs'
const quote=v=>{
 if(v==null)return ''
 let s=String(v)
 if(typeof v==='string'&&/^\s*[=+@-]/.test(s)&&!/^-\d+(\.\d+)?$/.test(s))s="'"+s
 return /[,"\r\n]/.test(s)?'"'+s.replaceAll('"','""')+'"':s
}
const csv=(head,rows)=>{
 for(const row of rows)if(row.length!==head.length)throw Error('unexpected column count')
 return '\ufeff'+[head,...rows].map(r=>r.map(quote).join(',')).join('\r\n')+'\r\n'
}
const idFields=['会话','工单','工具','模型','档位','独立开发序号','批次']
const identity=r=>[r.id,names[r.task],r.tool,r.name,efforts[r.effort],r.n,phaseName(r.phase)]
const fix=n=>Number.isFinite(n)?Number(n.toFixed(4)):null
export function tables(d){
 const comparison=csv(['工单','工具','模型','档位','批次','开发份数','主交付通过','竞态版通过','实测竞争','两项均通过','移植对照有效','四项均检出','三项均完整','中位秒','最少秒','最多秒','实现改动行中位数','测试行中位数','输出用量中位数','输出量样本数'],
 d.groups.map(g=>[names[g.task],g.tool,g.name,efforts[g.effort],phaseName(g.phase),g.n,g.primary,g.race,g.races,g.ready,g.valid,g.allFour,g.overlap,fix(g.median),g.min,g.max,g.lines,g.testLines,g.tokens,g.usageN]))
 const attempts=csv([...idFields,'请求型号','工具回传型号','原生CLI','开始UTC','结束UTC','开发秒','提交','业务构建','旧测和新增测试','新增通过测试数','go vet','普通达标轮数','主交付','竞态版','交付与竞态','移植对照有效','稳定检出数','连续三轮不符的检查点','主交付未过原因','实现文件','新增行','删除行','实现变动行','测试文件','测试行','input_tokens','output_tokens','工具异常类别','容器数','源码目录','证据摘要'],
 d.rows.map(r=>[...identity(r),r.model,r.observed.join('/'),r.cli,r.started,r.ended,r.elapsed,yes(r.submitted),r.submitted?yes(r.built):'',r.submitted?yes(r.self):'',r.added.length,yes(r.vet),r.wins,yes(r.primary),r.race,yes(r.ready),yes(r.valid),r.caught,r.persistent.join(' '),r.reason,r.codeFiles,r.add,r.del,r.lines,r.testFiles,r.testLines,r.usage.input_tokens,r.usage.output_tokens,r.failures.join(' '),r.runs,'runs/repair-140/submissions/'+r.id,r.digest]))
 const checks=csv([...idFields,'检查分组','检查点总数','第1轮不符数','第2轮不符数','第3轮不符数','三轮均有观测','不符轮数','异常详情'],
 d.rows.flatMap(r=>r.groups.map(g=>[...identity(r),g.name,g.checks,...[0,1,2].map(i=>g.trials[i]??null),g.complete?'是':'否',g.failed,r.rounds.flatMap((z,i)=>z.issues.filter(x=>x.group===g.group).map(x=>(i+1)+'/'+x.id+' '+x.why.join(' '))).join(' | ')])))
 const regressions=csv([...idFields,'变更','正常对照','判定','测试名','断言行','触发次数1','触发次数2','触发次数3','测试1','测试2','测试3','完整包记录路径'],
 d.rows.flatMap(r=>Object.entries(variants[r.task]).map(([key,name])=>{
  const v=r.variants.find(x=>x.variant===key)
  return [...identity(r),name,r.control.join(' / '),v?probeLabels[v.state]:'无提交',v?.test,v?.line,...[0,1,2].map(i=>v?.hits[i]),...[0,1,2].map(i=>v?.results[i]),r.submitted?'runs/repair-140/evidence/'+r.id:'']
 })))
 const delta=(r,k)=>[names[r.task],r.name,k,efforts[r.prev],efforts[r.next],fix(r.from),fix(r.to),fix(r.time),fix(r.output),r.primary,r.ready,r.quality,r.impl,r.tests]
 const effortsTable=csv(['工单','模型','对照范围','原档','较高档','原中位秒','新中位秒','开发用时比','输出用量比','主交付变化','主交付与竞态均过变化','四项检出份数变化','实现行中位变化','测试行中位变化'],
 [...d.direct.map(r=>delta(r,'试跑两档')), ...d.pairs.map(r=>delta(r,'相邻档位'))])
 return {'comparison.csv':comparison,'attempts.csv':attempts,'checks.csv':checks,'regressions.csv':regressions,'effort.csv':effortsTable}
}
