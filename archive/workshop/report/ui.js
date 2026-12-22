(()=>{
'use strict'
const get=id=>document.getElementById(id)
const {d,st,files,csv,glossary,example}=JSON.parse(get('payload').textContent)
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
const html=(id,x)=>{get(id).innerHTML=x}
const attrs=(selector,k,v)=>document.querySelectorAll(selector).forEach(n=>n.setAttribute('aria-pressed',String(n.dataset[k]===v)))
const tag=(s,cls='')=>'<span class="tag '+cls+'">'+esc(s)+'</span>'
const name=id=>d.rows.find(r=>r.id===id)
const num=n=>Number.isFinite(n)?n.toLocaleString('zh-CN',{maximumFractionDigits:1}):'—'
const ratio=(a,b)=>Number.isFinite(a)&&b>0?num(a)+'/'+b:'—'
const signed=x=>x==null?'—':(x>0?'+':'')+num(x)
const yn=x=>x==null?'未测':x?'通过':'未通过'
const section=(k,h,s)=>'<div class="text"><small>'+k+'</small><h2>'+h+'</h2><p>'+s+'</p></div>'
const box=(head,body,cls='')=>'<div class="box '+cls+'"><b>'+head+'</b><p>'+body+'</p></div>'
const json=o=>'<pre>'+esc(JSON.stringify(o,null,2))+'</pre>'
const detail=(label,o)=>'<details><summary>'+esc(label)+'</summary>'+json(o)+'</details>'
const stat=(v,label)=>'<div><strong>'+v+'</strong><span>'+label+'</span></div>'
const point=(r,s,sub='result',key='')=>'<button class="pick" data-record="'+r.id+'" data-open="'+sub+'" data-key="'+key+'">'+esc(s)+'</button>'
const tbl=(head,body,cls='')=>'<div class="scroll"><table class="'+cls+'"><thead><tr>'+head.map(c=>'<th scope="col">'+c+'</th>').join('')+'</tr></thead><tbody>'+body.map(row=>'<tr>'+row.map((x,i)=>i?'<td>'+x+'</td>':'<th scope="row">'+x+'</th>').join('')+'</tr>').join('')+'</tbody></table></div>'
const jump=(t,s)=>'<button class="jump" data-order="'+t+'">'+esc(s)+' <span>→</span></button>'
const meter=(a,b)=>'<span class="meter"><i style="width:'+(b>0?100*a/b:0).toFixed(2)+'%"></i></span>'
const gate=w=>tag(w.gate.expand?'扩至 19 档':'保留四档',w.gate.expand?'good':'')
const counts=p=>stat(p.complaint+'/36','通过投诉现场')+stat(p.ready+'/36','完整交付')+stat(ratio(p.all,p.valid),'测试八项全检出')
const tiny=r=>r.name.replace('GPT-','').replace(' Astra','').replace('Gemini 4 ','')+' '+d.efforts[r.effort]
let active=d.work[0],diag=st.detail[0],cost='seconds',current,sub='result',selected='',mode='diff',file=0,target=0
const units={seconds:' 秒',output:' tokens',lines:' 行',tests:' 行'}
function summary(){
 html('intro','<small>V1.6　/　存量项目维护实验　·　四档试跑</small><h1>修完眼前的 Bug，<br>测试还守得住吗？</h1><p>试跑 36 次，只有中断恢复达到扩量门槛，再开发 45 次。共 '+d.total.ready+'/'+d.total.n+' 份通过原定交付验收。下方先看试跑。</p><div class="figures">'+counts(d.pilot)+'</div><div class="subline">同一 Go 项目 · 三张合成工单 · 每档每题独立开发三次</div>')
 html('takeaway','<div class="two">'+box(st.verdict,st.second)+box('相邻回退 · 有效配对合计',st.direct)+'</div><p class="note">检出中位数只用有效对照。换机题的 Neon High 有一套对照无效，配对合计排除该题。相邻回退每套分别验 3、3、5 项。计时包含自测与等待，不同工具的用量不可直接换算成费用。</p>'+'<button class="jump" data-follow="migrate">查看参考实现的补充复核 →</button>')
 html('orders',d.work.map((w,i)=>'<article><div class="spread"><small>'+w.code+'</small>'+gate(w)+'</div><h3>'+w.title+'</h3><p>'+st.detail[i].scene.title+'</p><div class="split"><b>现场 '+w.pilot.complaint+'/12</b><b>交付 '+w.pilot.ready+'/12</b></div><p>'+st.detail[i].gate+'</p>'+jump(w.task,'看实际响应')+'</article>').join(''))
 html('selection',st.expansion+' 扩量由试跑触发。追加档位跨时段，不能据此推断未扩量题的结果。')
 html('expanded','<small>03　中断恢复 · 扩至 19 档</small><h2>再让 15 档独立接手，结果怎样？</h2>'+
  '<div class="two">'+box('追加开发与验收',st.expanded.more)+box('GPT-6.2 → GPT-6.3 Astra · 复核后',d.recovery.matched)+'</div>'+
  tbl(['追加样本的两项回退','稳定检出','未触发','触发未检出','待复核'],st.expanded.cases.map(x=>[x.name,x.detected,x.untouched,x.missed,x.review]))+
  '<p class="note">'+st.expanded.focus+' 试跑选择了题目，不能推断其他工单的结果。</p>'+jump('restore','查看全部 19 档、代码和换版差值')+'<div class="box review-note"><b>部分测试使用了独立子进程</b><p>'+d.recovery.issue+' '+d.recovery.result+'</p><button class="jump" data-follow="restore">查看子进程复核和各档变化 →</button></div>')
 html('story','<small>04　同一回退，两份测试</small><h2>'+example.title+'</h2><p>'+example.intro+'</p><div class="two story">'+
  box('Low · 三轮仍全部通过',example.low+'<br>'+point(name(example.lowId),'查看每轮 '+example.skip.hits[0]+' 次触发的证据','tests','progress'),'badbox')+
  box('High · 三轮均报错',example.high+'<br>'+point(name(example.highId),'查看 '+example.pass.line,'tests','progress'),'goodbox')+'</div><p class="note">'+example.note+'</p>')
 html('featured','<small>05　试跑中的相邻回退</small><h2>修复有效，未来改坏了会报警吗？</h2><div class="three">'+d.work.map((w,i)=>{
  const info=st.detail[i],v=info.weakest,rows=d.rows.filter(r=>r.phase==='pilot'&&r.task===w.task)
  const find=state=>rows.find(r=>r.variants.some(a=>a.variant===v.key&&a.state===state))
  const a=find('caught'),b=find('missed')||find('untouched')
  return '<article><small>'+w.title+'</small><h3>'+v.short+' · '+ratio(v.pilot.caught,w.pilot.valid)+'</h3>'+meter(v.pilot.caught,w.pilot.valid)+'<p>'+info.near+'</p><div class="links">'+(a?point(a,'看检出样例','tests',v.key):'')+(b?point(b,'看未检出样例','tests',v.key):'')+'</div></article>'
 }).join('')+'</div><p class="note">每题展示稳定检出份数最少的一项相邻回退，并列时按预先固定的目录顺序选择。相邻回退在原始项目中不存在，来自完成修复后单独引入的变更。它们衡量测试能发现什么，无法换算成真实事故率。</p>')
 duels()
}
function duels(){
 const val=g=>g.med[cost],row=(g,m,max)=>'<div class="mini '+m+'"><span>'+m+'</span>'+meter(val(g),max)+'<b>'+num(val(g))+(val(g)==null?'':units[cost])+'</b></div>'
 const pair=(a,b)=>'<span class="from">'+a+'</span><span class="arr">→</span><b>'+b+'</b>'
 html('duels','<div class="duel head"><span>工单 / 系列</span><span>成本中位数</span><span>完整交付</span><span>全部检出</span><span>相邻检出</span></div>'+st.pairs.map(p=>{
  const a=p.low,b=p.high,max=Math.max(val(a),val(b)),n=d.work.find(w=>w.task===p.task).near
  return '<div class="duel"><div>'+jump(p.task,p.order)+'<span class="cap">'+p.name+'</span>'+(p.complete?'':'<small>对照不齐</small>')+'</div><div class="bars">'+row(a,'Low',max)+row(b,'High',max)+'</div>'+
   [['完整交付',a.ready+'/3',b.ready+'/3'],['全部检出',ratio(a.med.caught,8),ratio(b.med.caught,8)],['相邻检出',ratio(a.med.adjacent,n),ratio(b.med.adjacent,n)]].map(([k,l,r])=>'<div class="compare"><span>'+k+'</span>'+pair(l,r)+'</div>').join('')+'</div>'
 }).join('')+'<p class="note">数字按 Low → High 排列。每一组的两条色带独立缩放，最长的一条代表本组较高的成本。</p>')
}
function work(task){
 const i=d.work.findIndex(w=>w.task===task)
 active=d.work[i];diag=st.detail[i]
 const w=active,s=diag.scene
 html('tasks',d.work.map(x=>'<button data-order="'+x.task+'" aria-pressed="'+(x===w)+'">'+x.title+'</button>').join(''))
 html('scene','<div class="scene"><small>'+w.code+'　/　'+num(w.size.lines)+' 行 Go　/　每轮 '+num(w.meta[0].checks)+' 个检查点</small><h2>'+s.title+'</h2><p>'+s.intro+'</p><div class="flow">'+[s.a,s.b,s.c].map((x,n)=>'<div><b>0'+(n+1)+'</b>'+x+'</div>').join('')+'</div><div class="two">'+box('原工程',s.before,'badbox')+box('独立修复',s.after,'goodbox')+'</div><p>'+s.effect+'</p>'+detail('对照原始记录 · '+w.point+' · 第 1 轮',w.scene)+'</div>')
 get('scope').value='all'
 get('scope').closest('label').hidden=!w.gate.expand
 get('filter').value='all'
 html('decision',box(gate(w)+'　'+w.pilot.ready+'/12 完整交付',diag.gate+' '+(w.gate.expand?'追加的 15 档各开发三次。':'没有启动本题的额外请求。'))+
  '<p class="note">'+diag.main+' '+diag.near+'</p>'+detail('查阅四档各自的检查点与扩量判定',w.gate))
 get('followup').hidden=w.task==='receipt'
 if(w.task==='migrate')supplement()
 if(w.task==='restore')processes()
 tiers()
}
function processes(){
 const x=d.recovery
 html('followup','<small>04　事后复核 · 保留原判</small><h2>交接数据被测试工具先读走了</h2>'+
  '<div class="two">'+box('原始移植',x.issue,'badbox')+box('同一套新工具复核 57 份',x.fix,'goodbox')+'</div>'+
  '<p class="note">'+x.result+' '+x.more+'</p>'+
  detail(x.orderNote,x.order)+
  box('四档试跑 · 复核后重看 Low 与 High',st.pairedReview.detail+' '+st.pairedReview.note)+
  tbl(['中断恢复','原有效','复核有效','八项全中','检出中位','相邻中位','取消保展','保留旧作'],x.tiers.map(t=>[
   t.label,t.before+'/3',t.valid+'/3',ratio(t.all,t.valid),ratio(t.mid,8),ratio(t.adjacent,3),ratio(t.abandon,t.valid),ratio(t.retain,t.valid)
  ]),'relay-tiers')+'<h3>同档换版 · 使用复核后的检出</h3><p>'+x.matched+'</p>'+
  tbl(['档位','6.2 检出','6.3 检出','中位差','6.2 相邻','6.3 相邻','开发用时倍数'],x.versions.map(p=>[
   d.efforts[p.a.split('-').at(-1)],ratio(p.old,8),ratio(p.current,8),signed(p.diff),ratio(p.oldNear,3),ratio(p.newNear,3),p.seconds.toFixed(2)+'×'
  ]),'relay-pairs')+box('一次交接的实际记录',x.example.detail+' '+point(name(x.example.id),'看复核记录','after'))+'<h3>原来对照失效的提交</h3><div class="links">'+x.invalid.map(id=>point(name(id),id,'after')).join('')+
  '</div><p class="note">每个提交的「补充复核」均含对应测试和证据位置。原定交付结果前后不一致的有 '+x.changes+' 份。没有改动模型源码，没有新增开发样本。上表的复核中位数要求三份对照均有效。</p>')
}
function supplement(){
 const a=d.review
 html('followup','<small>04　事后复核 · 不计入原交付与扩量</small><h2>'+a.summary.title+'</h2>'+
  '<div class="two">'+box('原判 · 一套对照无效',a.summary.problem,'badbox')+box('只修正参考副本',a.summary.repair,'goodbox')+'</div>'+
  '<p class="note">'+a.answer+'</p>'+box('四种异常输入都能拒绝的份数',a.byTier+' '+a.impact)+
  tbl(['原提交','原检出','修正后检出','正常与合法空白','编码层拒收换行','三轮重复偏差'],a.rows.map(r=>[
   point(name(r.original),tiny(name(r.original))+' · '+r.n,'after'),r.beforeValid?ratio(r.before,8):'对照无效',ratio(r.after,8),yn(r.validInputs),yn(r.allEdge),esc(r.repeated.join(' / ')||'—')
  ]))+'<p class="note">'+a.summary.limits+' 点击上表编号查看两次判定和异常输入示例，切换到回归测试查看原判。</p>'+
  detail('原始对照失败位置和摘要',a.plan)+a.rows.map(r=>detail(r.id+'　修正后检出 '+ratio(r.after,8),r)).join(''))
}
const inScope=r=>r.task===active.task&&(get('scope').value==='all'||r.phase===get('scope').value)
function tiers(){
 const list=active.tiers.filter(inScope)
 html('tiers',tbl(['模型与档位','第 1 / 2 / 3 份','现场','交付','对照','检出','相邻','秒','输出量','实现行','测试行'],list.map(g=>[
  esc(g.label)+' <small>'+(g.phase==='pilot'?'试跑':'追加')+'</small>',
  '<div class="picks">'+g.ids.map(id=>{const r=name(id);return '<button class="trial '+(r.ready?'yes':'no')+'" data-record="'+id+'" title="'+esc(id)+'">'+r.n+' '+(r.ready?'通过':'未过')+'</button>'}).join('')+'</div>',
  g.complaint+'/3',g.ready+'/3',g.valid+'/3',ratio(g.med.caught,8),ratio(g.med.adjacent,active.near),num(g.med.seconds),num(g.med.output),num(g.med.lines),num(g.med.tests)
 ])))
 const pairs=active.pairs.filter(x=>x.type==='version')
 get('versions').hidden=!pairs.length||get('scope').value!=='all'
 if(pairs.length)html('versions','<small>同档换版 · GPT-6.2 → GPT-6.3 Astra</small><h2>同一档位，换版后改变了什么？</h2>'+tbl(['档位','批次','交付差','检出中位差','相邻中位差','耗时倍数','输出倍数'],pairs.map(p=>[
  d.efforts[name(active.tiers.find(t=>t.profile===p.a).ids[0]).effort],p.phases[0]===p.phases[1]?'同批':'跨批',signed(p.ready),signed(p.complete?p.caught:null),signed(p.complete?p.adjacent:null),p.duration?.toFixed(2)+'×',p.output==null?'—':p.output.toFixed(2)+'×'
 ]))+'<p class="note">差值按新版减旧版，倍数按新版除旧版。跨批的两版在不同时间开发。每档三次，双方均有三套有效对照才显示检出差。</p>')
 matrix()
}

const marks={caught:'检出',untouched:'未触发',missed:'漏检',review:'复核',control:'对照',unavailable:'未测',none:'—'}
function matrix(){
 const filter=get('filter').value
 const take={all:()=>true,ready:r=>r.ready,failed:r=>!r.ready,partial:r=>r.valid&&!r.all,invalid:r=>!r.valid}
 const list=d.rows.filter(r=>inScope(r)&&take[filter](r))
 const cols=diag.list.map(x=>'<span title="'+esc(x.name)+'">'+x.short+'</span>'+(x.adjacent?'<small>相邻</small>':''))
 html('matrix',list.length?tbl(['点击提交或单元格',...cols,'检出'],list.map(r=>[point(r,tiny(r)+' · '+r.n),...active.variants.map((v,i)=>{
  const state=r.variants[i]?.state??'none'
  return '<button class="cell '+state+'" data-record="'+r.id+'" data-open="tests" data-key="'+v.key+'" title="'+esc(v.name+' · '+(d.labels[state]??'无记录'))+'">'+marks[state]+'</button>'
 }),ratio(r.caught,8)]),'matrix'):'<div class="empty">当前筛选没有对应的提交。</div>')
 html('legend',Object.entries(d.labels).map(([key,val])=>'<span><i class="'+key+'">'+marks[key]+'</i>'+val+'</span>').join(''))
 html('variantInfo',detail('查看八种回退的定义与正常对照口径',Object.fromEntries(active.variants.map(v=>[v.key,v.kind+' · '+v.name])))+'<p class="note">先在正确副本跑三次，再逐一改变一个行为。检出要求三次均触发、同一测试的同一位置三次失败。触发计数覆盖整套测试，无法单凭计数证明那一行就是问题根因。</p>')
}
const afterRecord=r=>(r.task==='restore'?d.recovery.items:d.review.rows).find(x=>x.original===r.id)
const lineLabel=s=>'<span class="line-label">'+esc(s)+'</span>'
function record(id,dest='result',key=''){
 current=name(id);selected=key;file=0;mode='diff';target=0
 get('record-title').textContent=current.label+' · '+d.work.find(w=>w.task===current.task).title+' · 第'+current.n+'份'
 get('record-id').textContent=id
 document.querySelector('[data-sub="after"]').hidden=!afterRecord(current)
 if(!get('record').open)get('record').showModal()
 select(dest)
}
function select(next){
 sub=next
 attrs('[data-sub]','sub',sub)
 const r=current
 get('record-body').scrollTop=0
 if(sub==='result'){
  const sample=r.samples.map(s=>detail(s.key+' · '+s.issue+(s.repeat?'　/　三轮复现':''),s)).join('')
  html('record-body','<div class="strip">'+tag(r.ready?'完整交付':'未完整交付',r.ready?'good':'warn')+tag('主交付 '+yn(r.primary))+tag('竞态版 '+r.race)+tag('普通 '+ratio(r.wins,3))+'</div><p>'+esc(r.reason||'原有测试、新增测试、三轮业务与竞态版都通过。')+'</p>'+
   tbl(['业务组','类别','第一轮','第二轮','第三轮','偏差','受阻'],r.groups.map(g=>[g.name,g.kind,...[0,1,2].map(n=>g.rounds[n]?.state??'未测'),g.bad,g.blocked]))+
   '<p class="note">受阻表示前一步未恢复，本步无法继续。连续步骤可能共享同一原因。缺失响应不算通过。</p>'+
   (sample?'<h3>第一轮 · 每组首个可观察的偏差</h3>'+sample:'')+
   detail('普通验收、竞态版及新增测试记录',{普通:r.issues,运行状态:r.reasons,重复检查点:r.recurring,竞态版:r.raceIssues,数据竞争:r.alarm,历史测试:r.old,新增通过:r.added,静态检查:r.vet}))
 }else if(sub==='tests'){
  html('record-body','<p>正常对照 '+esc(r.control.join(' / ')||'无记录')+'　·　检出 '+ratio(r.caught,8)+'　·　相邻 '+ratio(r.adjacent,d.work.find(w=>w.task===r.task).near)+'</p>'+
   (r.variants.map(v=>'<div class="variant '+(selected===v.variant?'focus':'')+'" id="test-'+v.variant+'"><div class="spread"><b>'+esc(v.name)+'</b>'+tag(d.labels[v.state],v.state)+'</div><p>'+esc(v.kind)+'　·　触发 '+esc(v.hits.map(a=>a??'—').join(' / ')||'无记录')+'　·　'+esc(v.results.join(' / ')||'无移植记录')+'</p>'+
    (v.line?'<div class="links">'+lineLabel(v.test)+'<button class="pick" data-jump="'+esc(v.line)+'">'+esc(v.line)+' ↗</button></div>':'')+'</div>').join('')||'<p>本次未得到可移植的测试。</p>'))
  if(selected)get('test-'+selected)?.scrollIntoView({block:'center'})
 }else if(sub==='after'){
  const a=afterRecord(r)
  html('record-body','<div class="strip">'+tag('原检出 '+ratio(a.before,8))+tag('复核检出 '+ratio(a.after,8),a.valid?'good':'warn')+'</div>'+
   (a.explanation?'<p class="note">'+esc(a.explanation)+(a.cause==='legacy'?' <button class="pick" data-jump="shift_handover_test.go:686">查看原断言 ↗</button>':'')+'</p>':'')+
   (a.examples??[]).map(e=>detail('补充检查 '+e.key+' · '+e.issue+(e.repeat?'　/　三轮复现':''),e)).join('')+
   '<p>'+a.id+'　·　'+(a.channels?'正常对照子进程数 '+a.childCounts.join(' / '):'拒收两代编码内换行 '+yn(a.allEdge))+'</p>'+
   tbl(['复核项目','原始判定','复核判定','复核触发','复核失败位置'],a.rows.map((z,i)=>[
    esc(z.name),d.labels[r.variants[i]?.state]??'—',d.labels[z.state],z.hits.join(' / '),z.line?'<button class="pick" data-jump="'+esc(z.line)+'">'+esc(z.line)+'</button>':'—'
   ]),'after-table')+detail('三轮运行结果、证据位置和摘要',a))
 }else if(sub==='code')source()
 else html('record-body','<div class="two">'+box('开发用时 '+num(r.seconds)+' 秒','输入 '+num(r.input)+'　/　输出 '+num(r.output))+box('实现改动 '+r.lines+' 行','新增 '+r.add+'　删除 '+r.del+'　测试 '+r.tests+' 行')+'</div>'+
  '<p>'+esc(r.cli)+'　·　请求 '+esc(r.model)+'　·　'+(r.observed.length?'回传 '+esc(r.observed.join(', ')):'仅按请求记录，工具未回传型号')+'</p>'+
  json({id:r.id,phase:r.phase,startedUTC:r.started,finishedUTC:r.finished,events:r.events,tools:r.tools,originalUsage:r.usage,code:r.code,timedOut:r.timedOut,failures:r.failures,problems:r.problems,containers:r.runs,files:r.files,digest:r.digest})+
  '<p class="note">本地查看完整记录</p>'+json(['bash workshop/local.sh inspect '+r.id,'bash workshop/local.sh inspect '+r.id+' files']))
}
function source(){
 const src=files[current.id],f=src[file]
 if(!f){html('record-body','<p>没有可展示的源码文件。</p>');return}
 const lines=f.rows.filter(([l,r])=>mode==='diff'||r).map(([l,r,s])=>{
  const status=mode==='final'?'':l&&r?'':l?'del':'ins'
  return '<div class="line '+status+(target&&target===r?' highlight':'')+'" data-line="'+r+'"><span>'+(mode==='diff'?l||'':'')+'</span><span>'+(r||'')+'</span><i>'+(status==='ins'?'+':status==='del'?'−':' ')+'</i><code>'+esc(s)+'</code></div>'
 }).join('')
 html('record-body','<div class="sourcebar"><select id="file" aria-label="改动文件">'+src.map((x,i)=>'<option value="'+i+'" '+(i===file?'selected':'')+'>'+esc(x.path)+'</option>').join('')+'</select><span>+'+f.add+' / −'+f.del+'</span><div class="switch"><button data-code="diff">对比</button><button data-code="final">提交版</button></div></div><div class="code" tabindex="0" aria-label="源代码">'+lines+'</div>')
 attrs('[data-code]','code',mode)
 if(target)get('record-body').querySelector('.highlight')?.scrollIntoView({block:'center',inline:'nearest'})
}
function methods(){
 const t=d.totals
 const downloads=Object.keys(csv).map(k=>'<button class="download" data-save="'+k+'">'+glossary[k.split('.')[0]]+'<small>'+k+' ↓</small></button>').join('')
 const sha='验收与题面清单 SHA-256　'+d.config
 html('method','<small>方法与下载　/　'+d.tag+'</small><h1>这次比较能说明什么？</h1>'+
  '<p>一次开发是一份新提交。每次提交的三轮验收用于检查复现，样本量仍为一。三张工单来自同一个展览管理项目。结果覆盖这些工单、指定的原生工具与本次运行环境。</p>'+
  '<section><h2>下载本地数据</h2><div class="three">'+downloads+'</div><p class="note">CSV 直接从本页导出，使用 UTF-8 编码。原始响应、独立复算程序和全部提交见 <a href="'+d.release+'">发布页的完整 ZIP</a>。</p></section>'+
  section('01　设计','先固定规则，再发出开发请求','三份独立起始工程均附现场材料、产品文档与七个原有测试。开发上限 45 分钟，每个客户端最多三个并行工作区。按同一档位和工单独立开发三次，不补发、不挑选。Codex 只记录请求型号，Gemini 以实际回传为准。')+
  section('02　验收','把投诉现场、完整交付与测试检出分开','投诉现场只看该业务组的三轮结果。主交付要求合规提交、构建、全部原有测试及至少一项新增测试通过，再通过三轮外部验收。完整交付还需要竞态版业务通过，且没有数据竞争报告。go vet 单列。新进程只接收保存的状态和后续指令，覆盖正常保存后重新打开的场景。')+
  tbl(['工单','项目行数','每轮检查点','其中历史','每轮重开','试跑','追加'],d.work.map(w=>[w.title,w.size.lines,w.meta[0].checks,w.meta[0].points.guard,w.meta[0].restarts,w.pilot.n,w.total.n-w.pilot.n]))+
  section('03　测试','拿掉候选实现，只带走新增测试','独立参考实现、八个单项回退各跑三次。正确对照三次都通过并且有共同通过的测试，才评分。稳定检出要求三个变更副本都触发同一行为，且同一测试的同一位置连续失败。超时、异常或证据不一致单列。每份测试的检出上限是八项。')+
  section('04　扩量','每题根据同一份试跑证据作决定','工具记录必须完整，至少一人完整交付。两档交付差至少两份，且较低档至少两份在同一业务点连续三轮出错，才按交付差扩量。若十二份全部交付且对照均有效，则要求同一对档位在至少两种相邻回退上同向出现 3 比 0。'+st.expansion)+
  section('05　读数','时间与代码量单列','时间包含工具等待、自测和同机并行影响。用量来自各客户端，输入与缓存字段口径不同。实现改动行按逐文件最长公共子序列计算增删之和，另列新增测试行。每档仅三份，不推断统计显著性、真实事故率或其他项目的表现。')+
  '<section><h2>核对实际执行</h2><p>从普通验收的 '+num(d.audit.ordinary)+' 个观测位置中可查到 '+num(d.audit.restarts)+' 次保存后重开，成功 '+num(d.audit.resumed)+' 次。独立复核了 '+num(d.audit.checks.caught)+' 组稳定检出的失败位置。校准记录另计。</p>'+
  tbl(['工具','调用次数','回传型号','输入量合计','输出量合计'],Object.entries(d.usage).map(([k,a])=>[k,a.n,a.identified,num(a.input),num(a.output)]))+'</section>'+
  '<section><h2>在本机复算</h2><p>'+d.controls+' 个校准配置，手写测试检出 24/24 种回退。含校准共 '+num(t.containers)+' 个容器，'+num(t.files)+' 份原始记录。实际执行开发与验收，工单数据为本地合成。</p><pre>bash workshop/local.sh check\nbash workshop/local.sh full\nbash workshop/local.sh inspect '+d.rows[0].id+'\nbash workshop/local.sh inspect example receipt</pre><p class="note">'+sha+'</p>'+detail('客户端版本与证据索引',{cli:d.cli,inventory:d.inventory,prepared:d.prepared,decided:d.decided,finished:d.finished,totals:t,audit:d.audit})+'</section>')
}
function page(view,task=active.task){
 attrs('[data-view]','view',view)
 document.querySelectorAll('.view').forEach(n=>n.hidden=n.id!==view)
 if(view==='work')work(task)
 scrollTo(0,0)
}
document.addEventListener('click',ev=>{
 const el=ev.target.closest('button')
 if(!el)return
 const t=el.dataset
 if(t.view)page(t.view)
 if(t.order)page('work',t.order)
 if(t.follow){page('work',t.follow);get('followup').scrollIntoView()}
 if(t.cost){cost=t.cost;attrs('[data-cost]','cost',cost);duels()}
 if(t.record)record(t.record,t.open,t.key)
 if(t.sub)select(t.sub)
 if(t.code){mode=t.code;target=0;source()}
 if(t.jump){
  const [path,n]=t.jump.split(':')
  file=files[current.id].findIndex(x=>x.path===path)
  target=Number(n);mode='final';select('code')
 }
 if(t.save){
  const url=URL.createObjectURL(new Blob([csv[t.save]],{type:'text/csv;charset=utf-8'}))
  const a=document.createElement('a');a.href=url;a.download=t.save;a.click()
  setTimeout(()=>URL.revokeObjectURL(url),2000)
 }
 if(el.id==='dismiss')get('record').close()
 if(el.id==='print')window.print()
})
document.addEventListener('change',ev=>{
 if(ev.target.id==='file'){file=Number(ev.target.value);target=0;source()}
 if(ev.target.id==='scope')tiers()
 if(ev.target.id==='filter')matrix()
})
summary()
methods()
})()
