import {count,dec,labels,probeLabels,variants,groups,median} from './data.mjs'
import {examples} from '../examples.mjs'

export const thousands=x=>Number.isFinite(x)?new Intl.NumberFormat('en-US').format(x):'—'
export const explain={
 caught:'在正常版本上通过，单项回退时三轮均触发，并在同一测试的同一位置失败。',
 untouched:'测试在三轮都通过，但未执行到能暴露这处差异的路径。',
 missed:'测试三次都触发了行为差异，却没有让断言失败。',
 review:'三轮证据不完整或不一致，不能认定稳定检出。',
 control:'正常版本上的新增测试未能持续通过，这组结果无法归因。',
 unavailable:'新增测试未能在独立实现上构建。'
}
export const signalText={ceiling:'交付仍然封顶',floor:'没有完整通过的提交',mixed:'同题出现可重复的交付差异',incomplete:'开发环境或工具存在异常',review:'差异仍需定位'}
export const titleFor=x=>({ceiling:'跨模块排障，四档都交付了',floor:'一张工单，哪些环节没修好',mixed:'同一张工单，哪些故障没修好',incomplete:'四档开发，逐份看交付证据',review:'交付出现差异，还需复核'}[x])
export const fmtRatio=n=>Number.isFinite(n)?dec(n,2)+' 倍':'未取得'
export function narrative(d){
 const t=d.total
 const sorted=[...d.profiles].sort((a,b)=>a.seconds-b.seconds)
 const complete=sorted.filter(r=>r.ready===r.n)
 const clean=sorted.filter(r=>r.both===r.n)
 const first=complete[0],best=clean[0]
 const title=titleFor(d.signal)
 const summary=`新工单共 ${t.n} 份独立提交，${t.ready} 份同时通过主交付和竞态验收。修正参考实现后，${t.all} 份新增测试都检出了原六种回退。旧题另有 ${d.x.ready}/${d.x.total} 份原提交通过扩展验收。`
 const speed=first?`在三次都通过交付和竞态的档位里，${first.label} 开发中位用时最短，为 ${dec(first.seconds)} 秒。`:'没有档位能在三次开发中都通过交付与竞态。'
 const strict=best?best.id===first?.id?'再要求每份测试都检出原六种回退，最快档位相同。':`若再要求每份测试都检出六种回退，符合条件的最快档位是 ${best.label}（${dec(best.seconds)} 秒）。`:'若再要求每份测试都检出六种回退，四档都未能三次达标。'
 const cases=d.matrix.map(v=>({...v,...examples[v.key],label:labels[v.key]}))
 const slowest=[...cases].sort((a,b)=>a.caught-b.caught)[0]
 const issues=d.diagnoses.filter(t=>t.state!=='caught')
 const notReady=d.rows.filter(x=>!x.ready)
 const tests=issues.length?`${t.judged} 项移植判定中，${t.caught} 项稳定检出。${Object.entries(d.counts).filter(([k,n])=>k!=='caught'&&n).map(([k,n])=>n+' 项'+probeLabels[k]).join('，')}。`:
 `${t.judged} 项移植判定全部检出，六种已知回退都没有区分出档位。`
 const outcomes=d.pairs.map(p=>`${p.name} 升至 High 后，同时通过交付和竞态的份数从 ${p.low.ready} 变为 ${p.high.ready}，稳定检出从 ${p.low.caught} 项变为 ${p.high.caught} 项。开发中位用时为 Low 的 ${fmtRatio(p.seconds)}，输出量中位数为 ${fmtRatio(p.output)}。`)
 const conclusion=d.signal==='ceiling'?'这次升档没有增加完整交付的份数。':d.signal==='mixed'?'不同提交的业务结果出现了可复现的差异。':'这次试跑需分别检查交付、工具和测试记录。'
 const range=d.pairs.map(p=>p.seconds)
 const timeText=range.every(Number.isFinite)?`High 的开发中位用时为同系列 Low 的 ${dec(Math.min(...range),2)} 至 ${dec(Math.max(...range),2)} 倍。`:'部分工具缺少配对用时。'
 return {title,summary,speed,strict,first:first?.id,best:best?.id,cases,slowest,issues,notReady:notReady.map(r=>r.id),tests,outcomes,conclusion,timeText}
}
