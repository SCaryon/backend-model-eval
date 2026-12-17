import {labels} from './data.mjs'
import {story,sec,fraction,check,signed} from './text.mjs'
import {txt} from '../common.mjs'
const escape=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
function dots(n,total){
 return `<span class="dots" aria-hidden="true">${Array.from({length:total},(_,i)=>'<i'+(i<n?' class="win"':'')+'></i>').join('')}</span>`
}
function profilePair(d,pair){
 const members=d.profiles.filter(x=>pair.from===x.id||pair.to===x.id)
 return `<article class="panel comparison"><div class="head"><h3>${pair.effort}</h3><span>交付差 ${signed(pair.difference)} 份</span></div>
  <div class="cols"><b>请求档位</b><b>交付</b><b>四项全中</b><b>开发中位</b></div>
  ${members.map(p=>`<div class="cols result"><strong>${p.name.replace('GPT-','')}</strong>
   <div>${dots(p.delivered,3)}${fraction(p.delivered,3)}</div>
   <div>${dots(p.complete,p.valid)}${fraction(p.complete,p.valid)}</div><div>${sec(p.dev)}</div></div>`).join('')}
  <p class="caption">四种错误共检出 ${members.map(x=>fraction(x.hits,x.max)).join(' → ')} 项。新版开发用时为旧版的 ${pair.ratio.toFixed(2)} 倍。</p>
 </article>`
}
function probe(p,i){
 const parts=['caught','missed','untouched','review']
 return `<div class="probe"><div><small>0${i+1}</small>${escape(p.name)}</div><div class="stripe" aria-hidden="true">
 ${parts.map(k=>'<i class="'+k+'" style="width:'+100*p[k]/(p.n||1)+'%"></i>').join('')}</div>
 <strong>${fraction(p.caught,p.n)}</strong>
 <p>${parts.map(k=>labels[k]+' '+p[k]).join('　')}</p></div>`
}
function trial(r){
 return `<details data-effort="${r.effort}"><summary>
 <span class="who">${escape(r.label)}<small>第 ${r.n} 份</small></span>
 <span class="badge ${r.ready?'ok':'bad'}">${r.ready?'已交付':'未交付'}</span>
 <span class="quality">检出 ${r.quality?r.detected+'/4':'不计'}</span><span class="time">${sec(r.seconds)}</span>
 <span aria-hidden="true" class="chev">+</span></summary>
 <div class="more">
 <p>${escape(r.reason)}。原测试和新增测试${check(r.self)}，三轮业务${r.main.length?'通过 '+r.main.filter(Boolean).length+' 轮':'未运行'}，竞态版${check(r.race)}，go vet ${check(r.vet)}。</p>
 ${r.issues.map(x=>`<p class="issue"><b>${escape(x.id)} · ${escape(x.group)}</b><br>${escape(x.scene)}<br>${escape(x.mismatch[0])}</p>`).join('')}
 <div class="observed">${r.probes.map(p=>`<div><b>${escape(p.name)}</b><span>${labels[p.state]}</span>
 <small>${p.line?escape(p.line):'三轮触发 '+escape(p.hits.join(' / '))}</small></div>`).join('')}</div>
 <p class="mono">${escape(r.id)} · ${escape(r.packages.join(' / ')||'未提交实现')}</p>
 </div></details>`
}
export function dashboard(d){
 const t=d.total,s=story(d)
 return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>历史操作撤销 · 后端模型评测 v1.7</title><style>${txt('undo/report/page.css')}</style></head>
<body><main>
<header><div><span class="logo">↶</span>后端模型评测</div><span>V1.7　/　首题校准</span></header>
<section class="lead">
<div><div class="kicker">U–701　 /　 历史操作撤销</div>
<h1>${s.short}</h1>
<p>${s.test}真实调用模型开发，业务数据为本地模拟。</p></div>
<aside><span>完整交付</span><div>${t.delivered}<em>/${t.n}</em></div></aside></section>
<div class="gate"><strong>难度</strong><span>${s.gate}</span></div>
<section><h2>同档比较 <small>GPT-6.2 → GPT-6.3</small></h2>
<div class="grid">${d.pairs.map(p=>profilePair(d,p)).join('')}</div>
<p class="hint">每档 3 次独立开发。交付需自测、业务三轮及竞态版通过。四项全中按有效测试计算，单独报告。</p></section>
<section><h2>撤销 B，哪些作品应该留下</h2><div class="journey">
<div><small>01　编辑</small><b>松从晨改成夜，加入兰</b><p>后来同事又加入竹。整理历史后，交给另一个进程继续。</p></div>
<div><small>02　撤销</small><b>恢复晨，去掉兰，留下竹</b><p>第 4 版在展 2 件。增量和全量交接的展板都要与预期一致。</p></div>
<div><small>03　重送</small><b>第 5 版仍返回第 4 版回执</b><p>再添菊、整理并重开，重送撤销单。如今 3 件，原回执仍为 2 件。</p></div>
</div><p class="hint">另一分支中，如果兰后来被人改过，整单撤销要失败，松也必须保留“夜”。</p></section>
<section><h2>写出的测试能发现哪些错误</h2>
<div class="panel coverage"><div class="legend">${['caught','missed','untouched','review'].map(k=>'<span><i class="'+k+'"></i>'+labels[k]+'</span>').join('')}</div>
${d.probes.map(probe).join('')}</div>
<p class="hint">一份测试对一项错误最多计一次。正常对照稳定后，三轮都触发且同一断言失败才计为检出。数字为稳定检出份数 / 可评分份数。</p></section>
<section class="reviewbox"><h2>为什么打平 <small>试跑后复盘</small></h2>
<p>${s.why}</p><p>${s.overlap}</p><p>${s.next}</p></section>
<section><div class="head"><h2>逐份查看</h2><nav aria-label="选择推理档位"><button data-filter="all" aria-pressed="true">全部</button><button data-filter="medium" aria-pressed="false">Medium</button><button data-filter="high" aria-pressed="false">High</button></nav></div>
<div class="panel submissions">${d.profiles.flatMap(p=>p.trials.map(trial)).join('')}</div></section>
<footer><h3>如何理解这次结果</h3>
<p>首题用于校准，不能据此排列模型综合能力。先按匿名编号判断难度，再关联请求档位。${s.models}</p>
<p>每轮 ${d.meta.checks} 个检查点，其中 823 个为历史回归，8 个为交接条兼容。三轮验收只看复现。对照和候选分别运行 ${d.controlBoxes} 与 ${d.boxes} 次。开发上限 45 分钟，最多三路交错，耗时仅供参考。</p>
<p>常规评测保留中断恢复、重放回执。本轮只跑历史操作撤销。</p>
<code>${escape(d.cli)} · ${d.config.slice(0,12)}</code></footer></main>
<script>
const buttons=document.querySelectorAll('button[data-filter]')
for(const b of buttons)b.addEventListener('click',()=>{
 const f=b.dataset.filter
 for(const other of buttons)other.setAttribute('aria-pressed',String(other===b))
 for(const row of document.querySelectorAll('details'))row.hidden=f!=='all'&&row.dataset.effort!==f
})
</script></body></html>
`
}
