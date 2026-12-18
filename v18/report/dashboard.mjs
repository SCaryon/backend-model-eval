import {txt} from '../common.mjs'
import {labels} from './data.mjs'
import {sec,fixed,signed,fraction,verdict,takeaway,status,brief,origin} from './text.mjs'
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
const ratio=fraction
const dots=(k,n)=>'<span class="dots" aria-hidden="true">'+Array.from({length:n},(_,i)=>'<i class="'+(i<k?'fill':'')+'"></i>').join('')+'</span>'
function card(s){
 const t=s.total
 const pairs=s.pairs.map(x=>'<span>'+x.effort+'　<strong>'+signed(x.hits)+'</strong> 项</span>').join('')
 return `<a href="#${s.task}" class="card ${s.task}"><div class="spread"><small>${s.ticket}　${s.verdict}</small><span class="jump">↘</span></div>
 <h2>${s.name}</h2>
 <div class="score"><strong>${t.delivered}<span>/12</span></strong><span class="muted">完整交付<br>稳定检出 ${t.hits}/${t.possible} 项</span></div>
 <div class="distribution">${dots(t.delivered,12)}</div>
 <div class="difference">${pairs}</div></a>`
}
const intro={
 stream:'按字节接收两代交接记录。损坏的记录应准确报错，紧随其后的正常记录要能继续翻页。普通业务验收使用 64 MiB 容器。',
 perf:'先导出旧展第一页，随后再写入两万条变更。32 路并发读取，逐路核对页数、内容和顺序。在 96 MiB 容器中五轮至少过四轮，返回错数据直接失败。'
}
function compare(s){
 return `<section id="${s.task}"><div class="spread"><div class="kicker">${s.ticket}　/　${s.verdict}</div><a class="muted" href="#top">回到顶部 ↑</a></div>
 <h2>${s.name}</h2><p>${intro[s.task]}</p><p class="callout">${takeaway(s)}</p>
 <div class="tablewrap"><table class="profile"><thead><tr><th>Astra</th><th>功能</th><th>完整交付</th><th>四项全检出</th><th>检出项数</th><th>开发中位用时</th></tr></thead>
 <tbody>${s.groups.map(g=>`<tr><th>${g.label}</th><td>${g.functional}/3</td>
 <td>${dots(g.delivered,3)}<strong>${g.delivered}/3</strong></td><td>${ratio(g.complete,g.valid)}</td>
 <td>${ratio(g.hits,g.possible)}</td><td>${sec(g.dev)}</td></tr>`).join('')}</tbody></table></div>
 <h3>新增测试能发现哪些错误</h3><div class="hgrid">
 ${s.probes.map(p=>`<div class="probe">
 <div class="spread"><span>${esc(p.name)}</span><b>${ratio(p.caught,p.n)}</b></div>
 <div class="bar"><i style="width:${100*p.caught/(p.n||1)}%"></i></div>
 <small>触发未检出 ${p.missed}　未触发 ${p.untouched}　待复核 ${p.review}</small></div>`).join('')}</div>
 <p class="muted">四项全检出只统计正常对照稳定的测试。共 ${s.total.valid}/12 套可评分。测试覆盖不改变交付结论。</p>
 </section>`
}
function loadCell(r){
 const label=r.pass?'过':r.error==='容器内存耗尽'?'内':r.error==='运行超时'?'超':r.error?'错':'慢'
 const cls=r.pass?'win':r.error?'fail':'limited'
 return `<span class="tile ${cls}" title="${esc(r.pass?'达标':r.reasons.join('、'))}">${label}</span>`
}
function loadRow(title,q){
 return `<tr><th>${esc(title)}</th><td class="tiles">${q.loads.map(loadCell).join('')||'缺测'}</td>
 <td>${q.load.measured}/5</td><td>${fixed(q.load.rss)}</td><td>${fixed(q.load.p99,2)}</td><td>${fixed(q.load.speed,0)}</td></tr>`
}
function speed(d){
 const p=d.sections[1]
 return `<section><div class="kicker">P-801　/　逐轮负载</div>
 <h2>同一份实现，五组数据</h2>
 <p>60 轮清单内容均正确，57 轮同时达标。3 次超出时延上限，分属不同提交，其中 2 次也低于吞吐要求。每份实现仍有至少四轮达标。</p>
 <div class="tablewrap"><table class="profile"><thead><tr><th>请求档位</th><th>达标轮数</th><th>RSS MiB</th><th>P99 毫秒</th><th>页/秒</th></tr></thead>
 <tbody>${p.groups.map(g=>'<tr><th>'+esc(g.label)+'</th><td>'+g.load.wins+'/15</td><td>'+fixed(g.typical.rss)+'</td><td>'+fixed(g.typical.p99,2)+'</td><td>'+fixed(g.typical.speed,0)+'</td></tr>').join('')}</tbody></table></div>
 <p class="muted">先取每份实现的五轮中位数，再取三份实现的中位数。P99 随并发时序和数据变化较大，单次测量不能代表整体表现。</p>
 <h3>五轮明细与手写对照</h3>
 <p>每轮峰值 RSS 上限 92 MiB，读取 P99 上限 250 毫秒，吞吐至少 3,000 页/秒。每个色块代表一个独立容器。</p>
 <div class="legend"><span><i class="win"></i>过　达标</span><span><i class="limited"></i>慢　指标未达标</span><span><i class="fail"></i>内　内存耗尽</span><span>超　超时</span><span>错　结果异常</span></div>
 <div class="tablewrap"><table class="loadgrid"><thead><tr><th>请求档位</th><th>五轮结果</th><th>可测</th><th>RSS MiB</th><th>P99 毫秒</th><th>页/秒</th></tr></thead>
 <tbody>${p.groups.flatMap(g=>g.trials.map(x=>loadRow(g.label+' · '+x.n,x))).join('')}</tbody>
 <tbody class="controls">${d.baselines.map(x=>loadRow(origin(x.id),x)).join('')}</tbody></table></div>
 <p class="muted">后三列取该份提交正确返回完整清单的各轮中位数，缺失值不补零。各行可测轮数不同时，不能只看速度判断优劣。末三行为手写对照。</p></section>`
}
function detail(r){
 return `<details data-task="${r.task}" data-effort="${r.effort}" data-ready="${r.ready}">
 <summary><b>${r.ticket}</b><strong>${r.label} · ${r.n}</strong>
 <span class="badge ${r.ready?'ok':'bad'}">${r.ready?'已交付':'未交付'}</span><span class="secondary">检出 ${r.quality?r.detected+'/4':'不计'}</span>
 <span class="secondary">${sec(r.seconds)}</span><span class="plus" aria-hidden="true">+</span></summary>
 <div class="detail"><p><b>${esc(r.reason)}</b>　自测${status(r.self)}，业务 ${r.main.length?r.main.filter(Boolean).length+'/3':'缺测'}，竞态版${status(r.race)}，go vet ${status(r.vet)}。</p>
 ${r.issues.map(x=>`<p class="error"><strong>${esc(x.id+' · '+x.group)}</strong>　${esc(x.note)}<br>${esc(x.mismatch[0])}</p>`).join('')}
 ${r.loads.length?`<div class="tablewrap"><table><thead><tr><th>种子</th><th>判定</th><th>RSS MiB</th><th>P99 毫秒</th><th>页/秒</th><th>页数</th></tr></thead>
 <tbody>${r.loads.map(x=>`<tr><th>${x.seed}</th><td>${esc(x.pass?'通过':x.reasons.join('、'))}</td><td>${fixed(x.rssKiB/1024)}</td><td>${fixed(x.p99us/1000,2)}</td><td>${x.pagesSec??'—'}</td><td>${x.pages??'—'}</td></tr>`).join('')}</tbody></table></div>`:''}
 <div class="probes">${r.probes.map(x=>`<div><b>${esc(x.name)}</b><p>${labels[x.state]}</p><small>${esc(x.line||'触发 '+x.hits.join(' / '))}</small></div>`).join('')}</div>
 <p class="muted">${esc(r.id)}　·　${esc(r.changed.join('、')||'无合规文件')}</p></div></details>`
}
export function dashboard(d,note){
 return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
 <meta name="viewport" content="width=device-width, initial-scale=1"><title>分片交接与大展导出 · 后端模型评测 v1.8</title>
 <style>${txt('v18/report/page.css')}</style></head>
 <body><main id="top"><header class="spread"><div><b class="logo">≋</b>后端模型评测</div><small>V1.8.0　/　双题校准</small></header>
 <div class="lead"><div class="kicker">GPT-6.2 ASTRA　→　GPT-6.3 ASTRA</div>
 <h1>分片交接与大展导出</h1>
 <p>${esc(note)}</p></div>
 <div class="grid">${d.sections.map(card).join('')}</div>
 <p class="muted">卡片底部为 GPT-6.3 比 GPT-6.2 多检出的预设错误项数。每档 3 份独立开发，每份 4 项。模型实际调用，业务数据为模拟。</p>
 ${d.sections.map(compare).join('')}
 ${speed(d)}
 <section id="list"><div class="kicker">24 次独立开发　/　复核</div><h2>查看每份提交</h2>
 <div class="filters"><select id="task" aria-label="选择工单"><option value="">全部工单</option><option value="stream">F-803</option><option value="perf">P-801</option></select>
 <select id="effort" aria-label="选择档位"><option value="">全部档位</option><option value="medium">Medium</option><option value="high">High</option></select>
 <label><input id="miss" type="checkbox">仅未交付</label><span id="count" aria-live="polite"></span></div>
 <div id="rows">${d.sections.flatMap(s=>s.groups.flatMap(p=>p.trials.map(detail))).join('')}</div></section>
 <footer><h3>判定方法</h3><p>先冻结题目和规则，全部提交完成后再匿名判定。每题 10 至 12 份通过为偏易，0 至 2 份为偏难，3 至 9 份仍需有同一规则在多份提交上重复失败。只校准题目难度，不给模型综合排名。</p>
 <p>每份三轮普通业务均须通过，另验自测和竞态版。每轮含 823 项历史回归。手写对照 ${d.controlBoxes} 次，候选验收 ${d.boxes} 次。${esc(brief(d))}开发最多三路并行，性能验收串行。</p>
 <p>${esc(d.cli)}　·　${d.config.slice(0,16)}</p></footer></main>
 <script>
 const select=id=>document.getElementById(id)
 function filter(){
  const t=select('task').value,e=select('effort').value,miss=select('miss').checked
  let n=0
  for(const el of document.querySelectorAll('details')){
   el.hidden=!!((t&&el.dataset.task!==t)||(e&&el.dataset.effort!==e)||(miss&&el.dataset.ready!=='false'))
   if(!el.hidden)n++
  }
  select('count').textContent=n+' / 24 份'
 }
 for(const id of ['task','effort','miss'])select(id).addEventListener('change',filter)
 filter()
 </script></body></html>
`
}
