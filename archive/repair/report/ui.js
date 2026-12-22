'use strict'
;(()=>{
const {d,diffs,csv,groupNames,names,stories,replay}=JSON.parse(document.getElementById('payload').textContent)
const el=id=>document.getElementById(id)
const html=(id,s)=>{el(id).innerHTML=s}
const text=(id,s)=>{el(id).textContent=s}
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
const num=x=>Number.isFinite(x)?x.toFixed(1):'—'
const ratio=(a,b)=>b?a+'/'+b:'—'
const flag=b=>b===true?'通过':b===false?'未通过':'无记录'
const action=k=>({expand:'扩量',hold:'停止扩量',pending:'待复核'})[k]
const ticket={folio:['F-4821','旧链接为何又能看见撤回的作品','摄影师改过发布设置，访客在旧链接里又看到了撤回的作品。要同时修复分页、热缓存和历史导出，且不能逐版读取全部正文。'],
 stream:['S-730','换了订阅，进度为何不再更新','旧会话迟迟停不下来，新会话偶尔收不到后续消息。要处理在途取消、排队回执、新旧路由交接和退出等待。']}
const palette={caught:'#1b7765',missed:'#a4482e',untouched:'#ceded7',review:'#ffc16a',control:'#758389',unavailable:'#635d79',missing:'#dbd5e6'}
const labels={...d.definitions,missing:'无提交'}
const byId=Object.fromEntries(d.rows.map(r=>[r.id,r]))
const number=(n,k)=>`<div><b>${esc(n)}</b><small>${esc(k)}</small></div>`
const metric=(n,k)=>`<div class="metric"><small>${esc(k)}</small><b>${esc(n)}</b></div>`
const option=(value,k)=>`<option value="${esc(value)}">${esc(k)}</option>`
const entries=Object.values(d.byTask)
const pilotCount=entries.reduce((n,x)=>n+x.pilot.n,0)
const extended=d.total.n-pilotCount
const top=d.total
const title=g=>g.label+' · '+num(g.median)+' 秒'
let task=entries.find(p=>p.run.action==='expand')?.task??'folio',groups=[],current=null,view='business'
function start(){
 const slow=d.direct.map(r=>r.time)
 text('lead',extended?`从两道已有的 Go 项目工单出发，先做 ${pilotCount} 次独立开发，再按试跑结果补做 ${extended} 次。每档每题各三份。`:
  `4 个试跑档都修好了两道 Go 工单，未追加其余 15 档的 90 次开发。High 的开发中位用时为 Low 的 ${Math.min(...slow).toFixed(2)} 至 ${Math.max(...slow).toFixed(2)} 倍，四种回归都能检出的提交，Low 有 ${ratio(d.anchorsOnly.low.allFour,d.anchorsOnly.low.valid)}，High 有 ${ratio(d.anchorsOnly.high.allFour,d.anchorsOnly.high.valid)}。`)
 html('numbers',number(top.n,'独立开发')+number(ratio(top.primary,top.n),'主交付通过')+number(ratio(top.allFour,top.valid),'四项都检出 / 有效'))
 html('gates',entries.map(p=>`<div class="gate">
 <div class="cap"><strong>${p.name}</strong><span class="${p.run.action==='expand'?'go':''}">${action(p.run.action)}${p.extended.n?'　+'+p.extended.n+' 份':''}</span></div>
 <div class="flow" aria-hidden="true">${Array.from({length:12},(_,i)=>'<i class="'+(i>=p.gate.passed?'no':'')+'"></i>').join('')}</div>
 <div class="foot"><span>试跑主交付 ${p.gate.passed}/12</span><span>Low ${p.gate.low}/6　High ${p.gate.high}/6</span></div></div>`).join(''))
 html('qualityKeys',Object.keys(palette).filter(k=>entries.some(p=>p.detail.some(v=>v[k]>0))).map(k=>
  `<span><b class="key" style="background:${palette[k]}"></b>${labels[k]}</span>`).join(''))
 const a=d.anchorsOnly
 const details=[
  ['扩量条件','先用 GPT-6.3 Astra 与 Gemini 4 Neon 的 Low、High 各做三次。每题若全过、全失败、工具异常或找不到三次复现的业务差异就暂停。入选题保留原 12 份，补足其余 15 档。'],
  ['相同题目下的四个试跑档',`合并两题看，Low 主交付 ${ratio(a.low.primary,a.low.n)}，High 为 ${ratio(a.high.primary,a.high.n)}。新增测试能检出全部四种回退的分别有 ${ratio(a.low.allFour,a.low.valid)} 和 ${ratio(a.high.allFour,a.high.valid)}。此处排除扩量样本。`],
  ['主交付和并发复核',`工具正常结束、提交合规、构建与自测通过且三轮独立业务验收全过，才计入主交付。另用 Go 的 -race 运行首轮场景。${top.races} 份有数据竞争报告，通过也只能说明本次没有观测到。`],
  ['原始记录',`校准用 ${d.controls.boxes} 个独立容器，样本验收用 ${d.boxes} 个，其中 ${top.transfers} 次为测试移植。完整包根目录执行 bash repair/local.sh full 可离线复算。点击单次记录可查看会话名、源代码和证据摘要。`],
  ['耗时与型号',`计时包括工具等待、开发和自测。${top.observed} 次收到工具的型号回传，${top.n-top.observed} 次按请求记录。两套工具对输出用量的统计不同，不能直接比较费用。`],
  ['解读范围','这是合成的本地业务，提交与运行记录来自真实的原生工具会话。每档三份只适合描述这两道题。试跑结果用于选择扩量题目，未测组合不补零，不计算模型总榜。']
 ]
 html('methods',details.map(([h,p])=>'<article><h3>'+esc(h)+'</h3><p>'+esc(p)+'</p></article>').join(''))
 changeTask(task)
}
function changeTask(key){
 task=key
 const p=d.byTask[task],s=p.total
 groups=d.groups.filter(g=>g.task===task)
 document.querySelectorAll('[data-task]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.task===task))
 text('scope',`${groups.length} 档　/　${s.n} 份　/　主交付 ${s.primary} 份通过`)
 const [code,h,intro]=ticket[task]
 text('ticketName','工单　/　'+code)
 text('incident',h)
 text('intro',intro)
 const link=p.run.example?`<button class="linkbtn" data-id="${p.run.example}">复核试跑样本 ↗</button>`:''
 html('choice',`<strong>${s.ready}/${s.n} 份交付与竞态版均过</strong><p>${esc(p.run.reason)}</p>${link}`)
 html('steps',replay[key].map((v,i)=>`<button data-step="${i}"><small>0${i+1}</small>${esc(v.name)}</button>`).join(''))
 step(key==='folio'?1:3)
 html('family',option('','全部系列')+[...new Set(groups.map(g=>g.name))].map(k=>option(k,k)).join(''))
 for(const id of ['left','right'])html(id,groups.map(g=>option(g.profile,g.label)).join(''))
 el('left').value=groups[0].profile
 el('right').value=(groups.find(g=>g.name===groups[0].name&&g.effort==='high')??groups[1]).profile
 matrix()
 compare()
 quality()
 html('checks',p.checks.map(c=>`<div class="fact" title="三轮均有不符的提交 ${c.all} 份"><span>${esc(c.name)}</span>
 <div class="stack"><span style="background:#b95932;width:${100*c.failed/(c.measured||1)}%"></span></div><b>${ratio(c.failed,c.measured)}</b></div>`).join(''))
 text('note','竞态版独立列示。同一份测试必须在四种错误副本上都稳定检出才计一次，分母为移植对照有效的提交。实现为增删行之和，测试为新增行，两者取中位数。'+
  (p.quick?' 三次交付与竞态版均过的档位中，用时中位数最短的是 '+title(p.quick)+'。':' 没有档位三次交付与竞态版都通过。')+
  (p.thorough?' 再要求三份均检出四种回归，最快的是 '+title(p.thorough)+'。':' 没有档位三次同时满足交付、竞态和四种回归检出。'))
}
function step(i){
 const item=replay[task][i]
 document.querySelectorAll('[data-step]').forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.step)===i))
 html('observation',`<div><div class="eyebrow">${item.id}　/　${item.name}</div><p>${item.why}</p></div>
 <div class="compare-steps"><div><small>初始项目</small><b>${item.before}</b></div>
 <div><small>参考修复</small><b>${item.after}</b></div></div>
 <p class="hint">本轮模型提交中，有 ${ratio(item.ok,item.n)} 份在普通验收的第一轮通过该检查点。两列取自开发前的对照记录。</p>`)
}
function matrix(){
 const o=el('order').value,f=el('family').value
 const list=groups.filter(g=>!f||g.name===f)
 if(o!=='profile')list.sort((a,b)=>o==='time'?a.median-b.median:b[o]-a[o]||a.median-b.median)
 const max=Math.max(...groups.map(g=>g.median))
 html('ranking',list.map(g=>`<tr><td>${g.label}</td><td>${g.ids.map(id=>{
  const r=byId[id],desc=g.label+' 第 '+r.n+' 次，主交付'+flag(r.primary)
  return `<button class="${r.primary?'pass':'miss'}" data-id="${id}" aria-label="${desc}" title="${desc}">${r.n}</button>`
 }).join('')}</td>
 <td>${g.primary}/3</td><td>${g.race}/3</td><td>${ratio(g.allFour,g.valid)}</td>
 <td><span class="scale"><span style="width:${100*g.median/max}%"></span></span><span class="num">${num(g.median)}</span></td>
 <td>${g.lines??'—'} / ${g.testLines??'—'}</td></tr>`).join(''))
}
function compare(){
 const pair=['left','right'].map(id=>groups.find(g=>g.profile===el(id).value))
 html('duel',pair.map(g=>{
  return `<div class="duel"><h3>${g.label}</h3><div class="metrics">${metric(g.primary+'/3','主交付')+metric(g.ready+'/3','含竞态版')+metric(ratio(g.allFour,g.valid),'四项检出')+metric(num(g.median),'中位秒')}</div>
  <p class="hint">开发 ${num(g.min)} 至 ${num(g.max)} 秒　·　交付、竞态与四项检出同时满足 ${g.overlap}/3<br>实现改动中位 ${g.lines??'—'} 行　·　新增测试中位 ${g.testLines??'—'} 行</p>
  ${g.ids.map(id=>{const r=byId[id];return `<button class="linkbtn" data-id="${r.id}">第 ${r.n} 次 ↗</button>`}).join('　　 ')}</div>`
 }).join(''))
 const [a,b]=pair
 if(a.profile===b.profile){text('duelNote','当前选中了同一档位。换一个档位可查看两者的变化。');return}
 const diff=(x,y)=>x===y?'持平':(y>x?'多 ':'少 ')+Math.abs(y-x)+' 份'
 const timing='开发用时中位数为原来的 '+(b.median/a.median).toFixed(2)+' 倍'
 const output=a.tool===b.tool&&a.tokens&&b.tokens&&a.usageN===3&&b.usageN===3?'，输出用量中位数为原来的 '+(b.tokens/a.tokens).toFixed(2)+' 倍':''
 const quality=a.valid===3&&b.valid===3?'四项检出'+diff(a.allFour,b.allFour):'有效对照数量不足，未比较检出份数'
 text('duelNote',`从 ${a.label} 换到 ${b.label}，主交付通过数${diff(a.primary,b.primary)}，${quality}。${timing}${output}。`)
}
function quality(){
 const part=d.byTask[task]
 html('variations',part.detail.map(v=>{
  const legend=Object.keys(palette).filter(k=>v[k]).map(k=>labels[k]+' '+v[k]).join('　')
  const blocks=Object.keys(palette).filter(k=>v[k]).map(k=>`<span title="${labels[k]} ${v[k]}" class="${['untouched','review','missing'].includes(k)?'pale':''}" style="background:${palette[k]};width:${100*v[k]/part.total.n}%">${v[k]/part.total.n>=.07?v[k]:''}</span>`).join('')
  return `<div class="variation"><span>${v.name}</span><div class="stack" role="img" aria-label="${legend}" title="${legend}">${blocks}</div><b>${ratio(v.caught,part.total.valid)}</b></div>`
 }).join(''))
 html('proof',stories[task].samples.map(v=>`<button data-id="${v.id}" data-tab="quality"><div class="eyebrow">${v.label}　/　${stories[task].name}</div>
   <strong>${v.name} ↗</strong><span>新增测试 ${v.lines} 行　·　${v.line?'查看 '+esc(v.line):'查看三轮的实际触发和测试结果'}</span></button>`).join(''))
 const story=stories[task]
 html('caseNote',`<p>${esc(story.note)}</p><button class="linkbtn" data-example="${story.samples[1].id}" data-place="${story.location}">查看第 2 份的相关代码　${story.location} ↗</button>`)
}

function issues(list){
 return list.map(x=>`<div><code>${esc(x.id)}</code>　${esc(groupNames[current.task][x.group])}　${esc(x.why.join('，'))}</div>`).join('')
}
function business(r){
 const details=r.rounds.map((o,i)=>o.pass?'':`<div class="issue"><b>第 ${i+1} 轮　${esc(o.reason??o.issues.length+' 个检查点不符')}</b>${issues(o.issues)}</div>`).join('')
 const attempts=`<div class="matrix scroll"><table><thead><tr><th>业务分组</th><th>检查点总数</th><th>第 1 轮不符</th><th>第 2 轮不符</th><th>第 3 轮不符</th></tr></thead><tbody>${r.groups.map(g=>`<tr><td>${g.name}</td><td>${g.checks}</td>${[0,1,2].map(i=>'<td>'+(g.trials[i]??'—')+'</td>').join('')}</tr>`).join('')}</tbody></table></div>`
 return `<div class="metrics">${metric(flag(r.primary),'主交付')+metric(ratio(r.wins,r.rounds.length),'普通验收')+metric(r.race,'竞态版')+metric(num(r.elapsed),'开发秒')}</div>
 ${r.reason?'<p><strong>主交付未过</strong>　'+esc(r.reason)+'</p>':''}
 <p>合规提交${flag(r.submitted)}　·　业务构建${flag(r.submitted?r.built:null)}　·　新旧测试${flag(r.submitted?r.self:null)}　·　go vet ${flag(r.vet)}</p>
 ${attempts}${details}
 ${r.raceIssues.length?'<div class="issue"><b>竞态版业务检查</b>'+issues(r.raceIssues)+'</div>':''}
 <p>新增通过测试 ${r.added.length} 个　·　改动实现 +${r.add} / −${r.del} 行　·　新增测试 ${r.testLines} 行</p>
 <h3>原始记录</h3>
 <p>${esc(r.cli)}　·　请求 ${esc(r.requested)}　·　${r.observed.length?'回传 '+esc(r.observed.join('、')):'仅按请求记录'}　·　工具异常 ${esc(r.failures.join('、')||'无')}</p>
 <p>提交路径　<code>runs/repair-140/submissions/${r.id}</code><br>证据摘要　<code>${r.digest}</code></p>
 <p>在完整包里运行 <code>node repair/inspect.mjs ${r.id} overview</code> 查看复核入口。</p>`
}
function probes(r){
 const joined=arr=>arr.map(x=>x??'—').join(' / ')||'无'
 return `<div class="metrics">${metric(r.valid?r.caught+'/4':'—','稳定检出')+metric(r.testFiles,'新增文件')+metric(r.testLines,'新增测试行')+metric(r.transfers,'独立移植运行')}</div>
 <p>正确对照　${esc(joined(r.control))}。每项都在三个独立进程中运行，测试需留下相同的失败位置。点击断言可定位到测试源代码。</p>
 ${r.variants.map(v=>`<div class="probe"><strong>${esc(v.name)}　·　${labels[v.state]}</strong>
 <p>实际触发次数　${esc(joined(v.hits))}　　测试结果　${esc(joined(v.results))}</p>
 ${v.line?`<button data-line="${esc(v.line)}">${esc(v.test)}　↗　${esc(v.line)}</button>`:''}</div>`).join('')}
 <p>三次都执行了回退逻辑且测试通过，才记作触发未检出。未触发无法说明测试在实际遇到错误时会不会失败。正确对照不稳、异常退出和超时单列。</p>`
}
function source(r,location){
 const all=diffs[r.id]
 if(!all.length){text('readout','本次没有可展示的改动文件。');return}
 const [file,pos]=(location??'').split(':')
 const selected=all.find(f=>f.path===file)??all[0]
 html('readout',`<select id="file" aria-label="查看文件">${all.map(f=>option(f.path,f.path+'  (+'+f.add+' / −'+f.del+')')).join('')}</select>
 <p>左右两列为原行号和提交行号。绿色为新增，红色为删除。${pos?'金色为选中的源码行。':''}</p>
 <div class="code" tabindex="0" aria-label="代码变更"><section>${selected.rows.map(([a,b,s])=>`<div class="line ${b===Number(pos)&&b?'target':!a?'plus':!b?'minus':''}"><i>${a||''}</i><i>${b||''}</i><b>${!a?'+':!b?'−':''}</b><span>${esc(s)}</span></div>`).join('')}</section></div>`)
 el('file').value=selected.path
 el('file').onchange=()=>{source(r,el('file').value);el('file').focus()}
 const line=el('readout').querySelector('.target')
 if(line){
  const box=line.closest('.code')
  box.scrollTop=line.getBoundingClientRect().top-box.getBoundingClientRect().top-box.clientHeight/2
 }
}
function open(id,mode='business',file){
 const r=byId[id]
 current=r
 view=mode
 text('recordKind',names[r.task]+'　/　'+(r.phase==='pilot'?'试跑':'扩展')+'　/　'+id)
 text('recordName',r.label+' · 第 '+r.n+' 次')
 const g=d.groups.find(g=>g.task===r.task&&g.profile===r.profile)
 html('rep',g.ids.map((k,i)=>`<button aria-pressed="${k===id}" data-rep="${k}">第 ${i+1} 次</button>`).join(''))
 document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.view===mode))
 if(!el('record').open)el('record').showModal()
 if(mode==='source')source(r,file)
 else html('readout',mode==='quality'?probes(r):business(r))
 el('readout').scrollTop=0
}
function download(key){
 const href=URL.createObjectURL(new Blob([csv[key]],{type:'text/csv;charset=utf-8'}))
 const a=document.createElement('a')
 a.href=href;a.download=key
 document.body.appendChild(a);a.click();a.remove()
 setTimeout(()=>URL.revokeObjectURL(href),4000)
}
document.addEventListener('click',ev=>{
 const b=ev.target.closest('button')
 if(!b)return
 const x=b.dataset
 if(x.task)changeTask(x.task)
 if(x.step!==undefined)step(Number(x.step))
 if(x.id)open(x.id,x.tab??'business')
 if(x.example)open(x.example,'source',x.place)
 if(x.rep){open(x.rep,view);el('rep').querySelector('[aria-pressed="true"]').focus()}
 if(x.view)open(current.id,x.view)
 if(x.line){open(current.id,'source',x.line);el('readout').querySelector('.code')?.focus({preventScroll:true})}
 if(x.csv)download(x.csv)
 if(b.id==='dismiss')el('record').close()
 if(b.id==='printBtn')window.print()
})
for(const id of ['left','right'])el(id).onchange=compare
for(const id of ['order','family'])el(id).onchange=matrix
el('record').addEventListener('click',e=>{
 if(e.target!==el('record'))return
 const r=e.target.getBoundingClientRect()
 if(e.clientX<r.left||e.clientY<r.top||e.clientX>r.right||e.clientY>r.bottom)e.target.close()
})
start()
})()
