'use strict'
;(()=>{
 const get=id=>document.getElementById(id)
 const {d,files,st,labels,probeLabels,caseNames,examples,explain,review,csv,glossary,link}=JSON.parse(get('payload').textContent)
 const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
 const num=x=>Number.isFinite(x)?x.toLocaleString('en-US'):'—'
 const sec=x=>Number.isFinite(x)?x.toFixed(1)+' 秒':'—'
 const ratio=x=>Number.isFinite(x)?x.toFixed(2)+' 倍':'—'
 const ok=x=>x==null?'未测':x?'通过':'未通过'
 const pill=(state,label=ok(state))=>`<span class="pill ${state?'yes':state===false?'no':'na'}">${esc(label)}</span>`
 const metric=(title,main,hint)=>`<div class="stat"><span>${esc(title)}</span><strong>${esc(main)}</strong><small>${esc(hint)}</small></div>`
 const metrics=items=>`<div class="stats">${items.map(a=>metric(...a)).join('')}</div>`
 const intro=(k,title,text,stats)=>`<div class="intro"><div class="eyebrow">${k}</div><h1>${esc(title)}</h1><p>${esc(text)}</p>${stats?metrics(stats):''}</div>`
 const group=(root,key,value)=>get(root).querySelectorAll('[data-'+key+']').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset[key]===value)))
 const table=(head,rows,cls='')=>`<div class="scroll"><table class="${cls}"><thead><tr>${head.map(s=>`<th scope="col">${s}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>'<tr>'+r.map((c,i)=>i?'<td>'+c+'</td>':'<th scope="row">'+c+'</th>').join('')+'</tr>').join('')}</tbody></table></div>`
 const btn=(r,text,sub='overview',cls='textlink',variant='')=>`<button class="${cls}" data-id="${r.id}" data-open="${sub}" data-variant="${variant}">${text}</button>`
 const human=r=>r.label+' · '+r.n
 const mono=t=>`<code>${esc(t)}</code>`
 const boxes=(a,b,c)=>`<div class="note-box"><b>${esc(a)}</b><p>${esc(b)}</p>${c||''}</div>`
 const t=d.total
 get('date').textContent=d.date
 const nearTotals=d.profiles.map(p=>p.near)
 get('hero').innerHTML=intro('现场 01　/　离线展板 · Go 存量项目',st.title,st.timeText+`追加 ${d.follow.length} 种相邻故障，每档共测 ${d.profiles[0].neighborN} 项，检出 ${Math.min(...nearTotals)} 到 ${Math.max(...nearTotals)} 项。`,[
  ['交付与竞态',t.ready+' / '+t.n,'四档各自独立开发 3 次'],['六种回退全检出',t.all+' / '+t.n,'修正参考实现后复核'],
  ['相邻回退检出',t.near+' / '+t.neighborN,'事后探索，每份另测 12 项'],['旧题扩展验收',d.x.ready+' / '+d.x.total,'复用上版代码，分开统计']
 ])
 const measures={seconds:['开发中位用时',sec],lines:['实现改动中位行数',v=>num(v)+' 行'],tests:['新增测试中位行数',v=>num(v)+' 行'],output:['输出量中位数',num]}
 function scores(key){
  group('metric','metric',key)
  const [name,format]=measures[key],max=Math.max(...d.profiles.map(p=>p[key]),1)
  get('scores').innerHTML=`<div class="leader"><div class="cols legend"><div>原生工具下的档位</div><div>交付与竞态</div><div>测试检出</div><div>${name}</div><div>逐份查看</div></div>${d.profiles.map(p=>{
   const list=d.rows.filter(r=>r.profile===p.id)
   const pct=Math.max(0,p[key]/max*100).toFixed(2)
   return `<div class="cols profile ${p.effort.toLowerCase()}">
   <div class="name">${p.name}<em>${p.effort}</em></div>
   <div class="rate"><small>交付与竞态</small>${p.ready}<span>/3</span></div>
   <div class="rate"><small>测试检出</small>${p.caught}<span>/${p.judged}</span></div>
   <div class="track"><small>${name}</small><div><i style="width:${pct}%"></i></div><b>${format(p[key])}</b></div>
   <div class="sample">${list.map(r=>btn(r,`<span>${r.n}</span><small>${r.caught??'—'}/6</small>`,'overview','score-btn '+(r.ready?'pass':'warn'))).join('')}</div></div>`
  }).join('')}</div>`
 }
 scores('seconds')
 get('correction').textContent=review.correction
 get('pairs').innerHTML=d.pairs.map(p=>`<article class="pair"><div class="eyebrow">${p.name}　 /　HIGH ÷ LOW</div><b>${ratio(p.seconds)}<small>开发用时</small></b><b>${ratio(p.output)}<small>输出量</small></b>
 <p>交付与竞态　${p.low.ready}/3 → ${p.high.ready}/3　 ·　 稳定检出　${p.low.caught} → ${p.high.caught} 项</p></article>`).join('')
 function scene(key){
  const row=st.cases.find(c=>c.key===key)
  get('case-tabs').innerHTML=st.cases.map((r,i)=>`<button data-case="${r.key}" aria-pressed="${r.key===key}"><span>0${i+1}</span>${r.label}</button>`).join('')
  const data=examples.rows[key]
  get('scene-detail').innerHTML=`<div class="eyebrow">${row.id}　/　起始项目</div><h3>${esc(row.title)}</h3>
   <p>${esc(row.detail)}</p><div class="delta"><div><small>原工程返回</small><b>${esc(row.before)}</b></div><span>→</span><div><small>应有结果</small><b>${esc(row.after)}</b></div></div>
   <p>${esc(row.why)}</p><p class="counts"><strong>${row.complete} / ${t.n}</strong> 三轮都通过本组　 <strong>${row.caught} / ${row.total}</strong> 测试稳定检出该回退</p>
   <details><summary>核对输入、原始返回与预期</summary><p class="note">来自未修复工程。完整包的 dcheck-starter/main-1.json.gz 保存整轮响应与运行环境。</p>
   <pre>${esc(JSON.stringify(data,null,2))}</pre></details>`
 }
 scene('page')
 function matrix(mode){
  const rows=d.rows.filter(r=>mode==='all'||(mode==='partial'&&!r.all)||(mode==='ready'&&r.ready)||r.effort.toLowerCase()===mode)
  get('matrix').innerHTML=rows.length?table(['模型与序号',...caseNames.map(k=>labels[k]),'合计'],rows.map(r=>[btn(r,human(r),'tests'),...caseNames.map(k=>{
   const a=r.diagnoses.find(s=>s.variant===k)
   return a?btn(r,a.state==='caught'?'检出':probeLabels[a.state],'tests','cell '+(a.state==='caught'?'yes':'no'),k):'未测'
  }),num(r.caught)]),'heat'):'<p class="empty">无符合条件的提交。</p>'
 }
 matrix('all')
 get('filter').onchange=e=>matrix(e.target.value)
 get('test-note').innerHTML=`${esc(st.tests)} 点击单元格，查看三次触发情况、断言位置与新增代码。小屏可横向滚动。`
 get('extra-summary').innerHTML=`<p>${esc(review.short)}</p>`+table(['档位','旧端格式','新端格式','两项均通过','相邻回退检出','新增测试中位行数'],
  d.profiles.map(p=>[p.label,p.classic+'/3',p.modern+'/3',p.clean+'/3',p.near+'/'+p.neighborN,p.tests]))+
  `<p class="note">${esc(review.cursor)}</p><h3>12 种相邻回退的检出份数</h3>`
 get('neighbors').innerHTML=table(['变化内容',...d.profiles.map(p=>p.label.replace('GPT-6.3 ','').replace('Gemini 4 ','')),'合计'],
 d.nearby.map(a=>[esc(a.name),...a.totals.map(n=>pill(n===3,n+'/3')),a.caught+'/12']))
 get('extra-note').textContent=review.caution+' 点击上表中的任一开发序号，选择“追加诊断”查看各项的断言和未触发情况。'
 get('findings').innerHTML=`<div class="grid two">${boxes('交付与用时',st.speed+st.strict)}${boxes('测试证据',review.short)}${boxes('排障范围',review.scope)}${boxes('下一次怎么测',review.next)}</div>`
 get('old-hero').innerHTML=intro('现场 02　/　原封存提交','把旧题推到更长的历史',`上版的 24 份提交不改代码，逐份复测。${d.x.ready} 份通过三轮普通验收及单独的竞态检查。这是看过旧结果后增加的补充测量，旧版分数保留。`)
 get('old-cards').innerHTML=d.x.tasks.map((r,i)=>`<article class="note-box old-box"><div class="eyebrow">${i?'订阅切换':'旧链接再现'}</div><h3>${i?'15 代旧会话仍在收尾':'300 件作品，保留 256 版'}</h3><p>${i?'注册第 16 代后乱序放行，另核对 2,000 条投递及并发退出。':'32 个读取方并发操作，检查完整历史下的撤回、重发、旧游标与导出。'}</p><div><strong>${r.ready}/12</strong> 两项均通过</div><small>三轮普通验收合计 ${num(r.nobs)} ${i?'个状态检查点':'次读取响应'}</small></article>`).join('')
 function oldList(task){
  get('old-filter').innerHTML=d.x.tasks.map(r=>`<button data-old="${r.task}" aria-pressed="${r.task===task}">${r.name}</button>`).join('')
  get('old-list').innerHTML=table(['原提交','上版','普通通过','竞态版','普通观测量','源码清单摘要'],d.x.rows.filter(r=>r.task===task).map(r=>[
   btn(r,human(r),'old'),pill(r.old),r.wins+'/3',pill(r.racePass,r.race),num(r.nobs),mono(r.source.slice(0,12))]))
 }
 oldList('folio')

 get('method-hero').innerHTML=intro('复核指南　/　'+d.tag,'从一次开发到独立验收','四档使用相同启动工程和工单。两组客户端沿用上一版配置。每份只请求一次，所有开发结束后逐份验收，保留失败和限制。')
 const project=d.project
 get('method-details').innerHTML=`<div class="grid two">
 ${boxes('01　工程与约束',num(project.lines)+' 行 Go 代码包含 '+project.tests+' 行历史测试。'+project.editableFiles+' 个文件的 '+num(project.editable)+' 行实现可编辑。正确对照涉及的五个原文件共 '+project.reference+' 行。只使用本地合成业务。')}
 ${boxes('02　开发计时',d.cli.codex.version+' 与 agy '+d.cli.agy.version+'，各至多三份同时开发，限时 45 分钟。'+t.observed+' 份有工具回传型号，其他按请求记录。客户端不同，使用量不能直接换算为费用。')}
 ${boxes('03　主交付与竞态','每份先测历史测试和新增测试，再跑三轮外部验收，每轮 823 个检查点、1,133 次观测。以 Go 1.24.3 竞态版另跑第一轮，报告业务差异和竞争。无竞争报告不代表没有竞争。')}
 ${boxes('04　测试移植','只取新增测试。在正确实现和六个单项回退上各跑三次，正常对照稳定通过后才判断。整套测试的触发计数与断言位置是支持证据，不能单独证明每一行的因果关系。')}
 </div><section><h2>校准与复测</h2><p>本轮共 ${d.totals.containers} 个独立断网容器。${d.ctrl.length} 组校准包括手写对照、未修复项目、参考修正和单项回退。表中的不符数包括连锁影响。</p>
 <details><summary>展开全部校准记录</summary>${table(['对照编号','工单','预期通过','实际通过','三轮不符数','容器数'],d.ctrl.map(r=>[mono(r.id),r.task,r.proper?'是':'否',r.ready?'是':'否',r.bad.join(' / '),r.runs]))}</details></section>`
 get('downloads').innerHTML=Object.keys(glossary).map(k=>`<button class="download" data-csv="${k}.csv"><span>${glossary[k]}</span><small>${k}.csv　↓</small></button>`).join('')
 get('verify').innerHTML=`<p>在对应版本的项目根目录运行。完整 ZIP 含原始响应，可用 full 重新判定，不需要模型账号、Go、容器或网络。</p><pre>bash lab/local.sh check
bash lab/local.sh inspect example page
bash lab/local.sh inspect astra63-low-desk-1
bash lab/local.sh full</pre><div class="proof">配置 SHA-256${mono(d.config)}新工单证据摘要${mono(d.proof)}旧提交复测摘要${mono(d.x.proof)}全量记录索引摘要${mono(d.inventory)}</div>`
 function download(name){
  if(!Object.hasOwn(csv,name))return
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([csv[name]],{type:'text/csv;charset=utf-8'}))
  a.download=name;document.body.append(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
 }
 const dlg=get('record')
 let selected=null,focus='',chosenFile=0,codeMode='diff',lineNo=0
 function detail(r){
  const points=table(['业务组','第一轮','第二轮','第三轮','三轮观测'],r.groups.map(g=>[g.name,...[0,1,2].map(i=>pill(g.trials[i],g.trials[i]===false?g.errors[i]+' 处不符':ok(g.trials[i]))),num(g.n)]))
  const trouble=r.rounds.map((x,i)=>x.pass?'':`<p>第 ${i+1} 轮　${esc(x.reason||x.issues[0]?.id)}　${esc(x.issues[0]?.errors[0])}</p>`).join('')
  const summary=r.record?metrics([['旧版交付和竞态',ok(r.old),'保留原成绩'],['复测普通',r.wins+'/3','独立执行'],['复测竞态',r.race,'首轮输入'],['容器数',r.runs,r.name]]):
  metrics([['主交付',ok(r.primary),'普通通过 '+(r.wins??'—')+'/3'],['竞态版',r.race,'竞态与业务'],['测试检出',(r.caught??'—')+'/6','回退分开判断'],['开发',sec(r.seconds),'含工具等待']])
  const more=r.record?`<p>复测编号　${mono(r.record)}</p><a href="${link}runs/repair-140/submissions/${r.id}/attempt.json" target="_blank" rel="noreferrer">查看原提交记录 ↗</a>`:
  `<p>${esc(r.cli)}　·　${esc(r.observed.join('、')||'按请求记录 '+r.model)}</p>
  <p>实现 +${r.added} / −${r.deleted} 行　·　新增测试 ${r.tests} 行　·　输出量 ${num(r.output)}</p>
  <p>构建 ${pill(r.built)}　静态检查 ${pill(r.vet)}　历史与新增测试 ${pill(r.self)}</p>${r.problem?'<p>首个问题　'+esc(r.problem)+'</p>':''}`
  return `${summary}${more}${points}${trouble}<div class="proof">源码清单 SHA-256${mono(r.source)}本份记录摘要${mono(r.digest)}</div>`
 }
 function tests(r,key,extra){
  const result=(extra?r.near:r.diagnoses).map(v=>{
   const evidence=v.line?`<button class="textlink" data-jump="${esc(v.line)}">${esc(v.line)} →</button>`:'无稳定位置'
   return `<div class="verdict ${key===v.variant?'focus':''}" id="test-${v.variant}"><div>${pill(v.state==='caught',probeLabels[v.state])}<b>${esc(v.name)}</b></div><p>${esc(explain[v.state])}</p><small>触发计数　${v.hits.map(h=>h??'未知').join(' / ')}　　  三次结果　${v.results.map(esc).join(' / ')}</small><div class="jump">${v.test?mono(v.test)+'　':''}${evidence}</div></div>`
  }).join('')
  const status=extra?`<div class="type-verdict"><b>事后复核</b><span>旧端相册类型${pill(r.cursors[0].ok)}</span><span>新端起点字段${pill(r.cursors[1].ok)}</span></div><p>相邻回退检出 ${r.nearCount}/12。${esc(review.caution)}</p>`:
    `<p>初次参考对照　${esc(r.initial.control.join('、'))}。${r.initial.valid?'':'原参考缺少两处格式检查，原六项无法判断。'}修正后对照　${esc(r.controls.join('、'))}。</p>`
  return status+result+'<div class="proof">补充记录摘要'+mono(r.followup.digest)+'</div>'
 }
 function viewFile(r){
  const list=files[r.id],f=list[chosenFile]
  if(!f)return '<p>未收录可查看的源码改动。</p>'
  let skipped=0,lines=''
  const fold=()=>{if(skipped){lines+=`<div class="skip">省略 ${skipped} 行原文</div>`;skipped=0}}
  const active=new Set()
  for(const [i,line] of f.rows.entries())if(!line[0]||!line[1])for(let n=i-3;n<=i+3;n++)active.add(n)
  f.rows.forEach(([a,b,text],i)=>{
   if(codeMode==='final'&&!b)return
   if(codeMode==='diff'&&!active.has(i)){skipped++;return}
   fold()
   const kind=codeMode==='final'?'':!a?'ins':!b?'del':''
   const hi=lineNo&&b===lineNo?' highlight':''
   lines+=`<div class="line ${kind}${hi}" data-line="${b}"><span>${a||''}</span><span>${b||''}</span><code>${esc(text)||' '}</code></div>`
  })
  fold()
  return `<div class="pick"><label>文件<select id="file">${list.map((x,i)=>`<option value="${i}" ${i===chosenFile?'selected':''}>${esc(x.path)}　+${x.add} / −${x.del}</option>`).join('')}</select></label>
  <div class="seg"><button data-code="diff" aria-pressed="${codeMode==='diff'}">改动</button><button data-code="final" aria-pressed="${codeMode==='final'}">全文</button></div></div>
  <div class="code">${lines}</div><small>左侧为原始行号，右侧为提交行号。绿色表示新增，橙色表示删除。</small>`
 }
 function recordTab(key){
  group('record-nav','sub',key)
  const body=get('record-body')
  body.innerHTML=['tests','extra'].includes(key)?tests(selected,focus,key==='extra'):key==='code'?viewFile(selected):detail(selected)
  body.scrollTop=0
  const anchor=key==='tests'&&focus?get('test-'+focus):key==='code'&&lineNo?body.querySelector('.highlight'):null
  if(anchor)anchor.scrollIntoView({block:'center',inline:'nearest'})
 }
 function open(id,sub,variant){
  const old=sub==='old'
  selected=(old?d.x.rows:d.rows).find(x=>x.id===id)
  focus=variant;chosenFile=0;codeMode='diff';lineNo=0
  get('record-id').textContent=id
  get('record-title').textContent=human(selected)
  get('record-nav').innerHTML=(old?[['old','原提交复测']]:[['overview','交付'],['tests','六项复核'],['extra','追加诊断'],['code','源码']]).map(([key,title])=>`<button data-sub="${key}">${title}</button>`).join('')
  dlg.showModal();recordTab(sub)
 }
 document.addEventListener('change',e=>{
  if(e.target.id==='file'){chosenFile=Number(e.target.value);lineNo=0;recordTab('code')}
 })
 document.addEventListener('click',e=>{
  const b=e.target.closest('button')
  if(!b)return
  const a=b.dataset
  if(a.tab){
   for(const x of document.querySelectorAll('.view'))x.hidden=x.id!==a.tab
   group('nav','tab',a.tab);window.scrollTo(0,0)
  }
  if(a.metric)scores(a.metric)
  if(a.case)scene(a.case)
  if(a.old)oldList(a.old)
  if(a.csv)download(a.csv)
  if(a.id)open(a.id,a.open,a.variant)
  if(a.sub)recordTab(a.sub)
  if(a.code){codeMode=a.code;lineNo=0;recordTab('code')}
  if(a.jump){
   const [path,n]=a.jump.split(':')
   chosenFile=files[selected.id].findIndex(f=>f.path===path)
   codeMode='final';lineNo=Number(n);recordTab('code')
  }
  if(b.id==='dismiss')dlg.close()
  if(b.id==='print')window.print()
 })
 dlg.addEventListener('click',e=>{if(e.target===dlg)dlg.close()})
})()
