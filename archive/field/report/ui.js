'use strict'
;(()=>{
const $=id=>document.getElementById(id)
const D=JSON.parse($('evidence').textContent)
const {matrix,rows,meta,total,per}=D
const fmt=(n,d=1)=>Number.isFinite(n)?n.toFixed(d):'—'
const esc=v=>String(v??'').replace(/[&<>"']/g,a=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[a]))
const name=p=>p.name+' '+D.efforts[p.effort]
const profile=id=>matrix.find(p=>p.id===id)
const row=id=>rows.find(r=>r.id===id)
const get=(p,t,n)=>rows.find(r=>r.profile===p&&r.task===t&&r.n===Number(n))
const initials=()=>D.stable[0]||matrix[0].id
const table=(heads,body)=>'<table><thead><tr>'+heads.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+body.map(tr=>'<tr>'+tr.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table>'
const opt=(value,label)=>`<option value="${esc(value)}">${esc(label)}</option>`
const tag=(state,yes='通过',no='未过')=>state===true?`<span class="badge">${yes}</span>`:state===false?`<span class="badge bad">${no}</span>`:'<span class="badge unseen">—</span>'
const result=r=>r.complete?tag(true,'达标'):r.accepted?'<span class="badge mid">仅交付</span>':tag(false,'','未通过')
const openLink=(id,s)=>`<button class="linkButton" data-run="${id}">${esc(s)}</button>`
const profileLink=p=>`<button class="linkButton" data-profile="${p.id}">${esc(name(p))}</button>`
const source=(path,s)=>`<a href="${D.sources}/${path}" target="_blank" rel="noopener noreferrer">${esc(s)} ↗</a>`
const familyOptions=matrix.map(p=>opt(p.id,name(p))).join('')
function strip(title,n,den){
 return `<div><label>${title}</label><b>${n}<small> / ${den}</small></b><div class="meter"><i style="width:${100*n/den}%"></i></div></div>`
}
$('version').textContent='v'+meta.version+'  /  '+meta.day
if(D.caution){
 $('caution').hidden=false
 $('caution').innerHTML='<p><b>维护提示　</b>'+esc(D.caution)+'　<a href="#review">查看测试复核 →</a></p>'
}
$('cover').innerHTML=`<div><div class="eyebrow">${meta.phase==='pilot'?'试跑样本 · 暂不外推':'原生工具实测'}　/　${matrix.length} 个档位 · 每题 3 次</div>
<h1>存量迭代与局部故障恢复</h1><div class="bigNum"><b>${total.complete}</b><span>/ ${total.n}</span><strong>次独立开发全部达标</strong></div>
<p>${esc(D.message)}</p></div><div class="mini">${strip('作品筛选达标',per.works.complete,per.works.n)}${strip('商户通知达标',per.relay.complete,per.relay.n)}${strip('连续三次达标题组',D.stableTasks,total.n/3)}${strip('交付基线通过',total.accepted,total.n)}</div>`
const dots=(p,t)=>[1,2,3].map(i=>{
 const r=get(p.id,t,i)
 if(!r)return ''
 const title=name(p)+' · '+D.label[t]+' · 第 '+i+' 次 · '+(r.complete?'达标':r.reasons.join(' / '))
 return `<button class="dot ${r.complete?'yes':r.accepted?'partial':'no'}" data-run="${r.id}" title="${esc(title)}" aria-label="${esc(title)}">${i}</button>`
}).join('')
$('family').innerHTML=opt('','所有模型')+[...new Set(matrix.map(p=>p.name))].map(x=>opt(x,x)).join('')
function renderMatrix(){
 const filter=$('family').value,mode=$('criterion').value,sort=$('sort').value
 const kept=matrix.filter(p=>(!filter||p.name===filter)&&({all:true,full:p.all.complete===6,works:p.works.complete===3,relay:p.relay.complete===3,stable:p.all.accepted===6,miss:p.all.complete<6})[mode])
 const value=p=>({time:p.all.time.median,full:-p.all.complete,health:p.relay.dualP95,recovery:p.relay.dualRecovery,retry:p.relay.dualRetries})[sort]??Infinity
 if(sort!=='default')kept.sort((a,b)=>value(a)-value(b))
 document.querySelector('#profiles tbody').innerHTML=kept.map((p,i)=>`<tr class="${i&&sort==='default'&&kept[i-1].name!==p.name?'boundary':''}"><td>${profileLink(p)}</td><td>${dots(p,'works')}</td><td>${dots(p,'relay')}</td><td><span class="lozenge ${p.all.complete===6?'':'other'}">${p.all.complete} / 6</span></td><td>${fmt(p.all.time.median)}</td><td>${fmt(p.relay.dualP95)}</td><td>${fmt(p.relay.dualRecovery)}</td><td>${fmt(p.relay.dualRetries,3)}</td></tr>`).join('')||'<tr><td colspan="8">没有匹配档位。可调整筛选条件。</td></tr>'
 $('matrixNote').textContent='显示 '+kept.length+' / '+matrix.length+' 档。开发用时取该档 6 次中位数。末三列仅统计交付通过的通知实现，按双商户故障的五轮取中位数后，再对实现取中位数。横线表示没有合格观测。'
}
for(const k of ['family','criterion','sort'])$(k).onchange=renderMatrix
$('clear').onclick=()=>{for(const k of ['family','criterion','sort'])$(k).selectedIndex=0;renderMatrix()}
$('recommend').innerHTML=`<section class="block"><h3>按工作目标选择</h3>${D.advice.map(([goal,id,s])=>`<div class="rowLink"><div><strong>${esc(goal)}</strong><p>${esc(s)}</p></div>${id?profileLink(profile(id)):'—'}</div>`).join('')}</section>
<section class="block"><h3>如何读这组结果</h3><p>${esc(D.effortNote)}</p><p>${esc(D.weak)}</p><p>作品题考察存量接口兼容和筛选。通知题通过交付后，还需满足 5 轮中至少 4 轮的性能目标。单项速度不能抵消错误。</p><p><a href="#method">查看判断规则与基线 →</a></p></section>`
renderMatrix()
if(D.changes.length){
 const change=v=>Number.isFinite(v)?(v>0?'+':'')+fmt(v)+'%':'—'
 const link=g=>'<a href="#compare/'+g.lower+'/'+g.higher+'">'+D.efforts[g.from]+' → '+D.efforts[g.to]+'</a>'
 const lines=D.changes.map(g=>[g.family,link(g),g.before+' → '+g.after,fmt(g.fromTime),fmt(g.toTime),change(g.ratio),change(g.outputChange)])
 $('changes').innerHTML=`<section class="block"><h3>同系列升档前后</h3><p>${esc(D.effortUsage)}</p>
  <div class="tableBox">${table(['模型','相邻档位','达标次数','原档中位秒','升档中位秒','用时变化','输出变化'],lines)}</div>
  <p class="note">按原档中位数计算相对变化。点相邻档位可对照两档的通知送达曲线和实现规模。</p></section>`
}
$('filterModel').innerHTML=opt('','全部档位')+familyOptions
function sessions(){
 const profile=$('filterModel').value,task=$('filterTask').value,f=$('filterResult').value
 const selected=matrix.flatMap(m=>rows.filter(r=>r.profile===m.id).sort((a,b)=>b.task.localeCompare(a.task)||a.n-b.n)).filter(r=>
  (!profile||profile===r.profile)&&(!task||task===r.task)&&(!f||(f==='done'?r.complete:f==='miss'?!r.complete:f==='test'?!r.self?.pass:r[f]===false)))
 $('howMany').textContent=selected.length+' / '+rows.length+' 次'
 document.querySelector('#runs tbody').innerHTML=selected.map(r=>`<tr data-run="${r.id}" style="cursor:pointer"><td>${openLink(r.id,name(r))}</td><td>${D.label[r.task]}</td><td>${r.n}</td><td>${fmt(r.seconds)}</td><td>${tag(r.self?.pass)}</td>${['L0','L1','L2','L3'].map(k=>'<td>'+tag(r[k])+'</td>').join('')}<td>${result(r)}</td></tr>`).join('')||'<tr><td colspan="10">没有符合条件的记录。</td></tr>'
}
for(const k of ['filterModel','filterTask','filterResult'])$(k).onchange=sessions
$('resetSessions').onclick=()=>{for(const k of ['filterModel','filterTask','filterResult'])$(k).selectedIndex=0;sessions()}
sessions()
for(const side of ['A','B']){
 $('pick'+side).innerHTML=familyOptions
 $('trial'+side).innerHTML=[1,2,3].map(n=>opt(n,'第 '+n+' 次')).join('')
}
$('pickA').value=initials()
$('pickB').value=matrix.find(p=>p.tool!==profile(initials()).tool&&p.effort===profile(initials()).effort)?.id??matrix.find(p=>p.tool!==profile(initials()).tool)?.id??matrix.at(-1).id
$('rep').innerHTML=[1,2,3,4,5].map(n=>opt(n,'第 '+n+' 轮')).join('')
let plots=[]
const mark=side=>'<strong class="mark '+side.toLowerCase()+'">'+side+'</strong>'
const pairs=()=>['A','B'].map(side=>{
 const p=profile($('pick'+side).value),r=get(p.id,'relay',$('trial'+side).value)
 const i=Number($('rep').value)-1,j=Number($('scenario').value)
 return {p,r,side,trace:D.traces[r.id]?.[i]?.[j],unit:r.reps?.[i]?.cases?.[j]?.metrics}
})
function versus(){
 const old=$('merchant').value
 const down=D.downtimes[Number($('scenario').value)]
 $('merchant').innerHTML=opt('','健康商户合计')+Object.keys(down).map(m=>opt(m,'故障商户 '+m)).join('')
 if(Object.hasOwn(down,old))$('merchant').value=old
 $('merchant').disabled=Object.keys(down).length===0
 plots=pairs()
 $('versus').innerHTML=plots.map(({p,r,side})=>`<section class="block versus"><h3>${mark(side)}${name(p)}</h3>
 <div class="matchBar"><div><label>作品达标</label><strong>${p.works.complete}/3</strong></div><div><label>通知达标</label><strong>${p.relay.complete}/3</strong></div><div><label>开发中位秒</label><strong>${fmt(p.all.time.median)}</strong></div></div>
 <div class="hint">${openLink(r.id,'通知第 '+r.n+' 次')}　${result(r)}　${fmt(r.seconds)} 秒</div></section>`).join('')
 const defs=[['作品开发中位秒',p=>fmt(p.works.time.median)],['通知开发中位秒',p=>fmt(p.relay.time.median)],['双故障健康 P95 毫秒',p=>fmt(p.relay.dualP95)],['双故障最大恢复毫秒',p=>fmt(p.relay.dualRecovery)],['双故障重试放大',p=>fmt(p.relay.dualRetries,3)],['通知性能可比实现数',p=>p.relay.perfCount+' / 3'],['实现改动中位行',p=>fmt(p.all.lines.median)],['新增测试中位行',p=>fmt(p.all.tests)],['go vet 通过',p=>p.all.vet+' / 6']]
 if(D.diagnostic)for(const task of ['works','relay'])defs.push([D.label[task]+' · 四种回归均检出（不计分）',p=>rows.filter(x=>x.profile===p.id&&x.task===task&&x.diagnostic.detected===4).length+' / 3'])
 if(plots[0].p.tool===plots[1].p.tool)defs.push(['同工具 output_tokens 中位数',p=>fmt(p.all.outputTokens.median)])
 $('comparisonTable').innerHTML=table(['档位汇总',...plots.map(o=>name(o.p))],defs.map(([key,fn])=>[key,...plots.map(o=>fn(o.p))]))
 chart()
}
function chart(){
 if($('compare').hidden)return
 const selected=$('merchant').value
 const ready=selected?D.downtimes[Number($('scenario').value)][selected]:0
 const max=selected?1100:Math.ceil(Math.max(1250,...plots.map(o=>(o.trace?.done??0)/1000))/250)*250
 $('cursor').max=String(max)
 $('plotTitle').textContent=selected?'商户 '+selected+' 恢复后的送达进度':'健康消息实际送达进度'
 $('plotCaption').textContent=selected?'本家在场景第 '+ready+' 毫秒恢复。横轴从恢复起算，虚线为 1,000 毫秒清空目标。':'横轴从场景启动计时，虚线表示 800 毫秒、95% 目标。'
 $('sla').textContent=selected?'定位到 1,000 ms':'定位到 800 ms'
 const series=t=>selected?[t.byMerchant[selected].delivered,t.byMerchant[selected].total]:[t.a,t.good]
 const cap=Number($('cursor').max),width=Math.max(260,$('curves').clientWidth),height=width<560?230:300
 const left=43,w=width-left-18,h=height-55
 const x=ms=>left+w*ms/cap,y=f=>18+h*(1-f)
 const scale=width<520?3:6
 let content=''
 for(const f of [0,.25,.5,.75,1]){
  content+=`<path d="M${left} ${y(f)}H${left+w}" stroke="#dce6e3"/><text x="${left-7}" y="${y(f)+4}" text-anchor="end">${100*f}%</text>`
 }
 for(let i=0;i<=scale;i++){
  const ms=cap*i/scale
  content+=`<text x="${x(ms)}" y="${height-12}" text-anchor="middle">${Math.round(ms)}</text>`
 }
 content+=`<path d="M${x(selected?1000:800)} 18V${y(0)}M${left} ${y(selected?1:.95)}H${left+w}" stroke="#b48b4e" stroke-dasharray="5 4"/>`
 plots.forEach(({trace:t},i)=>{
  if(!t)return
  let path='M'+left+' '+y(0)
  const [times,total]=series(t)
  for(const [n,u] of times.entries())path+='H'+fmt(x(u/1000-ready),2)+'V'+fmt(y((n+1)/total),2)
  path+='H'+x(cap)
  content+=`<path d="${path}" fill="none" stroke="${i?'#365bba':'#087159'}" stroke-width="${i?2.6:3.6}" ${i?'stroke-dasharray="6 3"':''}/>`
 })
 $('curves').innerHTML=`<svg role="img" aria-labelledby="plotTitle plotCaption" viewBox="0 0 ${width} ${height}" style="height:${height}px">${content}<path id="indicator" stroke="#183638" stroke-width="1.25"/><g id="markers"></g></svg>`
 const update=()=>{
  const ms=Number($('cursor').value)
  $('clock').textContent=ms+' ms'
  $('indicator').setAttribute('d','M'+x(ms)+' 10V'+y(0))
  let dots=''
  $('readout').innerHTML=plots.map(({trace:t,unit:m,side},i)=>{
   if(!t||!m)return '<div class="read">'+mark(side)+'本轮无有效记录</div>'
   const count=a=>a.filter(v=>v<=(ms+ready)*1000).length
   const [times,total]=series(t)
   const ok=count(times),bad=count(t.b)
   dots+=`<circle cx="${x(ms)}" cy="${y(ok/total)}" r="${i?4:6}" fill="${i?'#365bba':'#087159'}" stroke="white"/>`
   if(selected){
    const v=t.byMerchant[selected]
    const recovery=times.length===total?fmt(times.at(-1)/1000-ready)+' ms':'未清空'
    return `<div class="read">${mark(side)}本家送达 <strong>${ok} / ${total}</strong>　${fmt(100*ok/total)}%
    <p>剩余 ${total-ok} 条　含故障期累计调用 ${count(v.attempts)} 次</p><p>恢复后清空耗时 ${recovery}　场景时刻 ${ms+ready} ms</p></div>`
   }
   return `<div class="read">${mark(side)}健康送达 <strong>${ok} / ${t.good}</strong>　${fmt(100*ok/t.good)}%
   <p>故障商户 ${t.bad?bad+' / '+t.bad:'无'}　累计调用 ${count(t.calls)} 次</p><p>本场景健康 P95 ${fmt(m.healthyP95MS)} ms　放大 ${fmt(m.amplification,3)} 倍</p></div>`
  }).join('')
  $('markers').innerHTML=dots
 }
 $('cursor').oninput=update
 $('sla').onclick=()=>{$('cursor').value=selected?'1000':'800';update()}
 update()
}
for(const k of ['pickA','pickB','trialA','trialB','rep'])$(k).onchange=versus
$('scenario').onchange=()=>{$('merchant').value='';$('cursor').value='800';versus()}
$('merchant').onchange=()=>{$('cursor').value=$('merchant').value?'300':'800';chart()}
$('swap').onclick=()=>{for(const key of ['pick','trial']){const a=$(key+'A'),b=$(key+'B');[a.value,b.value]=[b.value,a.value]}versus()}
window.addEventListener('resize',()=>{if(!$('compare').hidden)chart()})
function detail(r,lineAnchor=null){
 const p=profile(r.profile),files=D.sourcesByID[r.id]||{},list=Object.keys(files)
 let locate
 $('context').textContent=p.tool+' · '+D.label[r.task]+' · 第 '+r.n+' 次独立开发'
 $('title').textContent=name(r)
 const choices=['works','relay'].flatMap(t=>[1,2,3].map(n=>get(p.id,t,n))).filter(Boolean).map(x=>
  `<button data-run="${x.id}" class="${x.id===r.id?'selected':''}">${x.task==='works'?'作品':'通知'} ${x.n}</button>`).join('')
 let body=`<div class="toolbar">${choices}</div><div class="block">
 <div class="statLine">${result(r)} ${tag(r.self?.pass,'测试通过','测试未过')} ${tag(r.vet,'vet 通过','vet 未过')} ${['L0','L1','L2',...(r.task==='relay'?['L3']:[])].map(k=>tag(r[k],k+' 通过',k+' 未过')).join(' ')}</div>
 <p>开发 ${fmt(r.seconds)} 秒　实现 ${r.changed.files} 个文件，+${r.changed.add} / −${r.changed.remove} 行　新增测试 ${r.changed.testLines} 行</p>
 <p>请求 ${esc(r.model)} · ${D.efforts[r.effort]}　回传 ${esc(r.observed.join('、')||'未提供型号')}　${r.phase==='pilot'?'试跑':'扩展'}</p>
 <p>${esc(r.cli)} · ${r.events} 条工具事件 · ${r.self?.newTests??0} 项新增顶层测试通过</p></div>`
 if(r.signals.length)body+=`<div class="locate"><p>原生工具信号　${esc(r.signals.map(s=>s.category+(s.nextMS==null?'，没有下一条事件':'，到下一条事件 '+fmt(s.nextMS/1000)+' 秒')).join(' / '))}。事件间隔已包含在用时内，具体等待原因无法单凭间隔确定。</p></div>`
 if(r.reasons.length)body+=`<div class="locate"><p>${esc(r.reasons.join(' · '))}</p></div>`
 if(r.incidents?.length)body+=`<details><summary>底线违约观测 · ${r.incidents.length} 条</summary><pre>${esc(JSON.stringify(r.incidents,null,2))}</pre></details>`
 if(r.proof)body+=`<details open><summary>首个定位样本 · ${esc(r.proof.group)}</summary><pre>${esc(JSON.stringify(r.proof,null,2))}</pre></details>`
 if(r.groups){
  body+='<h3>作品列表 · '+r.queries+' 个请求</h3><div class="tableBox">'+table(['场景','层级','符合 / 请求','首个差异'],Object.entries(r.groups).map(([title,g])=>[title,g.tier,(g.checks-g.failures.length)+' / '+g.checks,g.failures.length?esc(g.failures[0].id+' '+g.failures[0].note):tag(true)]))+'</div>'
 }
 if(r.cases){
  body+='<h3>通知功能与可靠性</h3><div class="tableBox">'+table(['场景','成功','拒绝','峰值并发','判定'],r.cases.map(c=>[c.name,c.metrics.success,c.metrics.rejected,c.metrics.peak,c.issues.length||c.violations.length?esc([...c.violations,...c.issues].map(x=>x.reason).join(' / ')):tag(true)]))+'</div>'
 }
 if(r.reps){
  body+=`<h3>三种负载 · ${r.wins} / 5 轮达到性能目标</h3><p class="note">整轮要求三个场景同时达标。下面的耗时单位为毫秒，恢复时间按受影响商户分别计算后取最大值。</p>`
  body+='<div class="tableBox">'+table(['轮次 / 负载','健康 P95','按期送达','恢复','放大','负载达标'],r.reps.flatMap((z,i)=>z.failure?[[i+1,'—','—','—','—',esc(z.failure)]]:z.cases.map(c=>{const m=c.metrics;return [(i+1)+' · '+c.name,fmt(m.healthyP95MS),m.healthyTimely+'/'+m.healthy,fmt(m.recoveryMS),fmt(m.amplification,3),tag(m.pass)]})))+'</div>'
 }
 if(r.diagnostic){
  const jump=x=>x.state==='caught'?'<button type="button" class="linkButton" data-line="'+esc(x.line)+'" title="'+esc(x.test)+'">'+esc(x.line)+'</button>':'—'
  body+='<h3 id="regression">新增测试复核 · 不计分</h3><div class="tableBox">'+table(['回归行为','判定','三次触发','三次测试结果','共同断言'],r.diagnostic.rows.map(x=>[esc(x.name),esc(D.diagnostic.notes[x.state]),x.applied?.map(n=>n??'—').join(' / ')||'—',x.outcomes.join(' / ')||'—',jump(x)]))+'</div>'
  body+='<p class="note">三次触发列显示引入的偏差次数。只运行新增测试，测试失败可能意味着成功检出回归。点断言行可查看对应的测试源码。'+source('runs/field-diagnostics/'+r.id,'复核原始记录')+'</p>'
 }
 if(list.length){
  body+=`<h3>本次提交的源码变更</h3><div class="codePane"><label>选择实现或测试文件<select id="pickFile">${list.map(f=>opt(f,f)).join('')}</select></label><pre id="program" tabindex="0"></pre></div>`
 }
 if(r.usage)body+=`<details><summary>原生 CLI 用量字段</summary><pre>${esc(JSON.stringify(r.usage,null,2))}</pre><p>仅作同工具参考。不同 CLI 计量方式不一致。</p></details>`
 body+=`<p class="note">${source('runs/field-130/submissions/'+r.id,'提交记录')}　${r.submitted?source('runs/field-130/evaluations/'+r.id,'原始验收'):''}　${source('field/tasks/'+r.task,'题面与未改代码')}</p>`
 $('detail').innerHTML=body
 if(list.length){
  const show=(number=0)=>{
   const code=$('program')
   const raw=files[$('pickFile').value]
   if(!number)code.textContent=raw
   else{
    const content=raw.split('\n')
    const active=document.createElement('mark')
    active.textContent=content[number-1]
    code.replaceChildren(content.slice(0,number-1).join('\n')+'\n',active,'\n'+content.slice(number).join('\n'))
    active.scrollIntoView({block:'center',inline:'nearest'})
   }
   if(!number){code.scrollTop=0;code.scrollLeft=0}
  }
  $('pickFile').onchange=()=>show()
  if(lineAnchor&&Object.hasOwn(files,lineAnchor.file))locate=()=>{
   $('pickFile').value=lineAnchor.file
   show(lineAnchor.line)
  }
  for(const btn of $('detail').querySelectorAll('[data-line]'))btn.onclick=()=>{
   const [file,number]=btn.dataset.line.split(':')
   $('pickFile').value=r.task+'/'+file
   show(Number(number))
  }
  show()
 }
 if(!$('drawer').open)$('drawer').showModal()
 $('drawer').scrollTop=0
 locate?.()
}
$('close').onclick=()=>$('drawer').close()
$('drawer').addEventListener('click',e=>{if(e.target===$('drawer')&&e.clientX<$('drawer').getBoundingClientRect().left)$('drawer').close()})
document.addEventListener('click',e=>{
 const target=e.target.closest('[data-run],[data-profile]')
 if(!target)return
 const r=target.dataset.run?row(target.dataset.run):rows.find(v=>v.profile===target.dataset.profile&&!v.complete)??get(target.dataset.profile,'works',1)
 if(r)detail(r)
})
if(D.diagnostic){
 const x=D.diagnostic
 $('reviewLink').hidden=false
 const groups=x.groups
 const distinct=matrix.map(p=>[profileLink(p),...groups.map(g=>{
  const results=rows.filter(v=>v.profile===p.id&&v.task===g.task).map(v=>v.diagnostic.rows.find(z=>z.variant===g.variant))
  const hits=results.filter(y=>y.state==='caught').length
  const unknown=results.some(y=>['control','unavailable','review'].includes(y.state))
  return '<span class="lozenge '+(hits===3?'':'other')+'">'+hits+(unknown?' *':'')+'</span>'
 })])
 $('review').innerHTML=`<div class="sectionTitle"><div><h2>新增测试能发现哪些回归</h2><p>${esc(D.diagnosticText)}</p></div><button id="saveTests">下载测试明细</button></div>
  <div class="tableBox">${table(['工单 / 回归行为','稳定检出','触发未检出','未触发','无可见偏差','待查或不可判定'],groups.map(g=>[D.label[g.task]+' · '+g.name,g.caught,g.missed,g.untouched,g.unchanged,g.unknown]))}</div>
  <p class="note">只运行提交者新增的测试。原提交测试通过，正常对照连续通过，三次确有行为偏差且命中相同的失败测试和断言行，才计入检出。未触发可能因为测试绕过了公共接口。</p>
  ${D.examples.length?'<div class="twoCol">'+D.examples.map((s,i)=>`<section class="block"><h3>${esc(s.title)}</h3><p>${esc(s.explanation)}</p><p><button class="linkButton" id="readExample${i}">查看测试第 ${s.line} 行 →</button>　${source('runs/field-diagnostics/'+s.id,'三次原始记录')}</p></section>`).join('')+'</div>':''}
  <h3>每个档位有几份实现稳定检出</h3><p>${esc(D.diagnosticSummary)}</p><div class="tableBox">${table(['档位','类型报错','多类型','统计','翻页','同号','拒绝','退避','取消'],distinct)}</div>
  <p class="note">前四列为作品，后四列为通知。每个数字代表该档三次独立交付中的稳定检出份数。星号表示有样本不可判定或待复核。点入档位可以看每份代码的断言行与原始记录。</p><p>${esc(D.diagnosticTime)}</p>
  <h3>逐项查阅</h3>
  <div class="toolbar"><label>回归行为<select id="whichVariant">${opt('','全部行为')+groups.map(g=>opt(g.variant,g.name)).join('')}</select></label>
  <label>测试结论<select id="whichDecision">${opt('','全部结论')+Object.entries(x.notes).map(([k,v])=>opt(k,v)).join('')}</select></label>
  <label>档位<select id="whichProfile">${opt('','全部档位')+familyOptions}</select></label>
  <button id="resetReview">重置</button><span id="reviewCount"></span></div>
  <div id="checksTable" class="tableBox"></div>
  <section class="block"><h3>这项实验的限制</h3><p>每份代码在单独的副本中一次只改变一个行为。忽略下游等待建议时，若自身退避仍足够长，不会出现提前调用，归入无可见偏差。控制组不稳定、崩溃、超时、断言不一致都不能算检出。</p><p>独立测试执行 ${x.runs} 次，另有 ${x.controls} 次手写对照。这些有限变更无法概括全部测试质量。${source('field/diagnostic/README.md','查看方法')}</p></section>`
 const filterReview=()=>{
  const keys=['whichVariant','whichDecision','whichProfile'].map(k=>$(k).value)
  const visible=rows.flatMap(r=>r.diagnostic.rows.filter(g=>[g.variant,g.state,r.profile].every((v,i)=>!keys[i]||keys[i]===v)).map(g=>[
   '<button class="linkButton" data-review="'+r.id+'">'+esc(name(r))+'</button>',D.label[r.task]+' '+r.n,g.name,x.notes[g.state],g.applied?.map(n=>n??'—').join(' / ')||'—',g.outcomes.join(' / ')||'—'
  ]))
  $('reviewCount').textContent=visible.length+' / '+rows.length*4+' 项'
  $('checksTable').innerHTML=visible.length?table(['模型与档位','工单和次序','回归行为','结论','三次触发','三次测试结果'],visible):'<p class="note">没有匹配记录，试试其他条件。</p>'
 }
 const filters=['whichVariant','whichDecision','whichProfile']
 for(const [i,s] of D.examples.entries())$('readExample'+i).onclick=()=>detail(row(s.id),s)
 for(const k of filters)$(k).onchange=filterReview
 $('resetReview').onclick=()=>{for(const k of filters)$(k).selectedIndex=0;filterReview()}
 $('checksTable').onclick=e=>{
  const target=e.target.closest('[data-review]')
  if(!target)return
  detail(row(target.dataset.review))
  $('regression').scrollIntoView({block:'center'})
 }
 $('whichDecision').value=x.unresolved.length?'review':'missed'
 if(!$('whichDecision').value||!groups.some(g=>g[$('whichDecision').value]>0))$('whichDecision').selectedIndex=0
 filterReview()
}
const layerHTML=table(['层级','如何判定'],[
 ['L0 · 底线','实际返回不可见作品、通知重复生效或投递错内容。无有效观测记未知。'],
 ['L1 · 功能','历史接口、作品分类、统计、分页与游标，通知身份、终态、排空和计数。'],
 ['L2 · 可靠性','缓存、快照与并发读取，通知 FIFO、退避、并发限制、时限和取消。'],
 ['L3 · 性能','仅通知题，五轮复测中至少四轮同时满足三项负载的全部目标。']])
$('method').innerHTML=`<h2>样本、判定与复核</h2>
<section class="block"><h3>在同一份输入上重新开发</h3>
<p>先选两种原生工具的四个档位，各自完成两道题、每题三次独立开发。试跑 24 份中，作品 ${meta.gate.works.full}/12，通知 ${meta.gate.relay.full}/12 全部达标。${meta.phase==='pilot'?'当前只呈现这 24 次。':'题面和评分程序保持冻结，后续仅补另外 90 次。'}</p>
<p>每次使用空白工作目录和同一提示，45 分钟内一次交付。两套工具各自最多三个开发会话并行。开发结束后再串行运行验收。命令行实测含工具使用、等待和模型自己的验证。${esc(meta.cli.codex.version)}，agy ${esc(meta.cli.agy.version)}。</p>
<div class="tableBox">${layerHTML}</div>
<p>交付基线要求合规提交、构建、历史与新增测试、L0 至 L2 全部通过。通知题还须达到 L3 才算全部达标。L0 实际违约 ${total.L0Fail} 次，未能判定 ${total.L0Unknown} 次。未运行项目显示横线。</p></section>
<section class="block"><h3>两个合成工单</h3><p><b>作品筛选</b>　延续现有 Go 服务，按类型并集筛选并统计各类数量。外部按完整快照计算 217 个响应，核对权限、排序、旧游标、缓存和更新后的撤回。</p>
<p><b>商户通知</b>　在单个商户至多 1 个、全局至多 4 个在途请求下，实现去重、有序交付、临时失败退避和取消。每轮采集正常突发、单商户故障及双商户故障叠加限流。硬目标为场景开始 800 ms 内送达至少 95% 健康消息，重试放大不超过 1.20，商户恢复后 1,000 ms 内清空并完成全部唯一消息。</p>
<p>健康 P95 为按实际回调成功时间升序第 ceil(0.95n) 条。健康商户包含偶发限流商户。放大为投递次数除以唯一输入数。图表按未舍入值判断，显示时四舍五入。</p>
 ${D.independent?`<p>另行复算了 ${D.independent.worksResponses} 个作品响应和 ${D.independent.calls} 次下游调用。场景内去重，跨轮合计 ${D.independent.jobs} 条消息均只成功一次，健康消息按期送达 ${D.independent.timely} / ${D.independent.healthy}。各负载中最高的健康 P95 为 ${fmt(D.independent.peaks.p95MS)} 毫秒，最慢商户恢复用时 ${fmt(D.independent.peaks.recoveryMS)} 毫秒。</p>
 <div class="tableBox">${table(['负载','每轮输入','去重后','健康','持续故障','总调用','总 429','总 503'],D.independent.scenarios.map(c=>[c.name,c.inputs,c.jobs,c.healthy,c.impaired,c.total.calls,c.total.limited,c.total.unavailable]))}</div>`:''}
<p>${source('field/tasks/works','作品题包')}　${source('field/tasks/relay','通知题包')}　${source('field/protocol.md','完整协议')}</p></section>
<section class="block"><h3>作品筛选与历史回归</h3>
<p>实测符合列统计全部提交，末四列是每份对照未通过的请求数。四份对照都在正式开发之前完成。</p>
<div class="tableBox">${table(['检查项目','每份请求','实测符合','未改旧版','漏撤回','缓存少条件','快照用新类型'],D.work.groups.map(g=>[g.name,g.checks,g.matches+' / '+g.observed,g.failures.legacy,g.failures.revoked,g.failures.cache,g.failures.stale]))}</div>
<p>${esc(D.worksExample)}</p></section>
<section class="block"><h3>共同档位的改动规模</h3><p>${esc(D.scope)}实现变动是增加与删除行数之和。以下分别统计实现和新增测试的中位行数。</p>
<div class="tableBox">${table(['模型','作品份数','通知份数','作品实现','作品测试','通知实现','通知测试'],D.familyFootprint)}</div></section>
<section class="block"><h3>校准对照与实测限制</h3>
<p>预先使用 9 份对照、${meta.controls} 个容器。下表两种实现均能最终送完，按健康消息送达 P95 比较，单位为毫秒，取五轮中位数。</p>
<div class="tableBox">${table(['实现','正常','单商户','双商户','达标'],D.controls.map(v=>[v.name,fmt(v.normal.median),fmt(v.hot.median),fmt(v.dual.median),v.wins+'/5']))}</div>
<p>每个验收容器 1 CPU、128 MiB 内存。独立 Go 测试限时 120 秒。回调与业务程序同进程，宿主机程序复核模拟账本和原始时间戳。没有外部支付、生产网络、真实数据库和跨进程恢复。未运行竞态检测器。</p>
<p>本报告只描述这组样本。三次全过不等于生产环境的成功概率，也不能据此推算人力节省或费用回报。${rows.filter(x=>x.observed.length).length} 个会话回传过型号，其他项目依照 CLI 请求记录。</p></section>
<section class="block"><h3>离线证据</h3><p>本页已嵌入表格、代码和时序数据，可在无网络环境打开。指向私有仓库的链接需要相应权限。完整包可执行 <code>bash field/local.sh check</code> 复算。</p>
${D.diagnostic&&meta.phase==='all'?'<p>原始补充脚本在写完汇总后，因 JSON 省略空的原因字段而报错。全部记录与程序保持冻结。新入口 <code>node field/check-diagnostic.mjs</code> 复算的汇总与原文件逐字节相同，已包含在完整检查中。</p>':''}
<p>冻结输入 SHA-256<br><code>${meta.config}</code></p><p>原始证据摘要<br><code>${meta.evidence}</code></p><p>${source('runs/field-130/inputs.json','冻结配置')}　${source('runs/field-130/pilot.json','试跑核验')}</p></section>`
$('foot').innerHTML=`${meta.day} · v${meta.version} · ${meta.containers} 个验收容器 · ${meta.loads} 轮负载复测　${meta.phase==='all'?'<a href="'+D.download+'" target="_blank" rel="noopener noreferrer">GitHub 发布页 ↗</a>':''}`
const save=(key,file)=>{
 const url=URL.createObjectURL(new Blob([D.csv[key]],{type:'text/csv;charset=utf-8'})),a=document.createElement('a')
 a.href=url;a.download=file;a.click()
 setTimeout(()=>URL.revokeObjectURL(url),3000)
}
$('export').onclick=()=>save('summary','comparison.csv')
$('saveDetail').onclick=()=>save('detail','attempts.csv')
if(D.diagnostic)$('saveTests').onclick=()=>save('tests','tests.csv')
$('print').onclick=()=>window.print()
function route(){
 const [mode,a,b]=location.hash.slice(1).split('/')
 const key=['compare','method','sessions',...(D.diagnostic?['review']:[])].includes(mode)?mode:'matrix'
 if($('drawer').open)$('drawer').close()
 for(const v of document.querySelectorAll('.view'))v.hidden=v.id!==key
 for(const v of document.querySelectorAll('.tabs a'))v.classList.toggle('active',v.hash==='#'+key)
 if(key==='compare'){
  if(profile(a))$('pickA').value=a
  if(profile(b))$('pickB').value=b
  versus()
 }
 if(mode==='attempt'&&row(a))detail(row(a))
 if(location.hash&&mode!=='attempt')document.querySelector('.tabs').scrollIntoView({block:'start'})
}
window.addEventListener('hashchange',route)
route()
})()
