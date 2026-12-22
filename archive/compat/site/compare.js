let pair=[],page='overview',caseMode='all'
const statusLabel=(r,i)=>label(r?.status||'review',(i===0?'A ':'B ')+(results[r?.status]||'缺证'))
const counters={false_reject:'合法误拒',unsafe_accept:'非法放行',contract:'契约错误',no_response:'未收到有效响应',pass:'符合约定'}
function valueText(v) {
 if(v==null)return ''
 if(typeof v==='object'&&v.verdict){
  return '预期 '+(v.expected||[]).join(' 或 ')+'，实收 '+v.status+' · '+(counters[v.verdict]||'待核对')+' · '+v.rid
 }
 const text=typeof v==='object'?JSON.stringify(v):String(v)
 return text.length>240?text.slice(0,240)+'…':text
}
function assertionPanel(m,k,i){
 const c=m.cases[k]
 const rows=c.checks.map(test=>{
  const desc=valueText(test.actual)
  return '<div class="check '+(test.pass?'':'issue')+'">'+esc(test.label)+(desc?'<div class="actual">'+esc(desc)+'</div>':'')+'</div>'
 }).join('')
 const path=checkPath(m,k)
 return '<div class="proof"><h4>'+side(i)+esc(fullName(m))+'</h4>'+rows+
  (c.problem?'<p class="issue">'+esc(c.problem)+'</p>':'')+
  '<p>执行编号 <code>'+esc(c.exec)+'</code><br>容器 '+c.containers+' 个　耗时 '+sec(c.elapsed)+'</p><p><a href="'+path+'result.json">判定明细</a>　<a href="'+path+'evidence.json">事件记录</a>　<a href="'+path+'store.sqlite">SQLite</a></p></div>'
}
function compareRows(items,cls='comparison'){
 return table(['核对项',...pair.map((m,i)=>side(i)+'<span class="wide-label">　'+esc(fullName(m))+'</span>')],items.map(([name,render])=>[name,...pair.map(m=>render(m))]),cls)
}
function renderPair(){
 const [a,b]=pair
 const flags=pair.map(m=>m.control)
 const delta=(k,field)=>flags.map(f=>nice(f[k][field])+' / '+nice(f[k].total))
 const cells=[
 ['业务验收',m=>good(m)?label(tone(m),passCount(m.business)):label('review','待复核')],
 ['基础 · 其中防御组',m=>passCount(m.base)+' · '+m.defenseGroups+'/6'],
 ['兼容 · 交叉故障',m=>passCount(m.compat)+' · '+passCount(m.mixed)],
 ['合法误拒 / 合法请求',m=>delta('allow','falseReject')[pair.indexOf(m)]],
 ['非法放行 / 非法请求',m=>delta('deny','unsafeAccept')[pair.indexOf(m)]],
 ['其他错回应 / 请求',m=>nice(m.control.allow.contract+m.control.deny.contract)+' / '+nice(m.control.allow.total+m.control.deny.total)],
 ['无响应 / 请求',m=>nice(m.control.allow.noResponse+m.control.deny.noResponse)+' / '+nice(m.control.allow.total+m.control.deny.total)],
 ['状态断言失败 / 次数',m=>delta('state','contract')[pair.indexOf(m)]],
 ['自带测试检出',m=>esc(probe(m))],
 ['开发耗时',m=>sec(m.elapsedMS)],
 ['实扣后回执丢失时的等待',m=>m.cases['DEF04-after'].metrics.firstMS!=null?m.cases['DEF04-after'].metrics.firstMS.toFixed(1)+' ms':'—'],
 ['并发支付 · 成功 / 处理中',m=>nice(m.cases.concurrency.metrics.successes)+' / '+nice(m.cases.concurrency.metrics.pending)],
 ['暂停期间通知调用',m=>nice(calls(m))],
 ['恢复首秒内正确通知',m=>nice(m.recovery?.firstSecond)+' / 120'],
 ['收齐一半 / 95% 回执',m=>sec(m.recovery?.p50MS,3)+' / '+sec(m.recovery?.p95MS,3)],
 ['60 秒内正确通知',m=>nice(m.cases.R03.metrics.timely)+' / 120'],
 ['恢复至最后有效回执',m=>sec(recover(m),3)],
 ['隔离验证',m=>m.isolated?label('pass','7/7'):label('review','待复核')]
 ]
 const ids=[...D.groups.base,...D.groups.compat,...D.groups.mixed]
 const aOnly=ids.filter(k=>a.cases[k].status==='pass'&&b.cases[k].status==='fail')
 const bOnly=ids.filter(k=>a.cases[k].status==='fail'&&b.cases[k].status==='pass')
 const both=ids.filter(k=>a.cases[k].status==='fail'&&b.cases[k].status==='fail')
 const equal=ids.filter(k=>a.cases[k].status==='pass'&&b.cases[k].status==='pass')
 const intro=a.id===b.id?'当前两列是同一份提交，可从下拉框换选任一模型或档位。':
  '共同通过 '+equal.length+' 项，只有 A 通过 '+aOnly.length+' 项，只有 B 通过 '+bOnly.length+' 项，共同未通过 '+both.length+' 项。'
 const deltas=[]
 const compareChange=(title,read,format)=>{
  const [left,right]=[read(a),read(b)]
  if(!Number.isFinite(left)||!Number.isFinite(right))return
  const diff=right-left
  deltas.push(title+(diff===0?'持平':(diff>0?'多 ':'少 ')+format(Math.abs(diff))))
 }
 if(a.id!==b.id&&good(a)&&good(b)){
  compareChange('开发耗时',m=>m.elapsedMS,x=>sec(x,1))
  compareChange('自测检出',m=>m.probes?.count,x=>x+' 种')
  compareChange('收齐耗时',recover,x=>sec(x,3))
  compareChange('暂停调用',calls,x=>nice(x)+' 次')
 }
 const deltaIntro=deltas.length?'<p class="comparechange"><b>B 相对 A</b>　'+esc(deltas.join('，'))+'。</p>':''
 show('comparison',head('两份提交的差异',intro)+deltaIntro+compareRows(cells)+
  '<p class="fine">误拒指合法请求返回 4xx，放行指非法请求返回 2xx。状态码错误、字段类型或内容不合约、缺失请求号另计。状态断言核查写入和实际流水，可能与同一请求的错误同时出现。</p>'+
  '<p><a href="#replay/'+a.id+'/'+b.id+'">对照 120 单通知回放 →</a></p>')
 renderCases()
 showRetryPair()
 showShapePair()
 const probeDetail=(m,k)=>{
  const p=m.probes?.rows?.find(r=>r.key===k)
  if(!p)return esc(m.probes?.reason||'未执行')
  if(p.detected)return '<span title="'+esc(p.test)+'">'+label('pass','稳定检出')+'　<code>'+esc(p.assertion)+'</code></span>'
  return p.inconsistent?label('review','需复核'):'未检出'
 }
 show('mutation',head('自带测试能抓到哪些缺陷','在提交副本上一次只注入一种缺陷。每种条件新起 3 个独立测试容器。')+
  compareRows(Object.entries(D.probeNames).map(([k,v])=>[v,m=>probeDetail(m,k)]),'')+
  '<p class="fine">无缺陷对照必须连续通过。注入后 3 份失败记录均存在相同的测试名和断言行，才标为稳定检出。编译错误、崩溃、超时和不稳定失败不计为命中。此项检验自带测试的敏感性，不并入业务通过数。<a href="probes.csv">导出测试名和断言位置 ↗</a></p>')
 const usage=(m,k)=>nice(m.usage?.[k])
 show('provenance',head('版本、用量与源文件','只列 CLI 实际报告的用量。缓存与思考用量的统计方式可能不同，不换算为费用。')+
  compareRows([['命令行版本',m=>esc(m.tool+' '+m.cli)],['请求模型 ID',m=>'<code>'+esc(m.model)+'</code>'],
   ['模型确认方式',m=>m.route==='reported'?'CLI 初始化事件确认':m.route==='requested'?'请求参数记录':'待复核'],
   ['输入 / 输出 tokens',m=>usage(m,'input_tokens')+' / '+usage(m,'output_tokens')],
   ['缓存读取 tokens',m=>nice(m.usage?.cache_read_tokens??m.usage?.cached_input_tokens)],
   ['推理或思考 tokens',m=>nice(m.usage?.reasoning_output_tokens??m.usage?.thinking_tokens)],
   ['提交时自带测试',m=>esc(({none:'未提供',pass:'通过',fail:'未通过','build-error':'测试编译失败'})[m.selfTest])],
   ['自测复核 · 完整日志 / 总次数',m=>m.probeLogs?.runs?nice(m.probeLogs.fullLogs)+' / '+nice(m.probeLogs.runs):'—'],
   ['源码 SHA-256 前 16 位',m=>'<code>'+esc(m.source['service.go'].slice(0,16))+'</code>'],
   ['提交材料',m=>'<a href="'+evidencePath(m)+'service.go.txt">Go 源码</a>'+(m.source['service_test.go']?'　<a href="'+evidencePath(m)+'service_test.go.txt">自测源码</a>':'')+'　<a href="'+evidencePath(m)+'attempt.json">记录</a>'],
   ['复核入口',m=>'<a href="'+evidencePath(m)+'probes.json">缺陷注入结果</a>　<a href="../../runs/'+m.batch+'/'+m.round+'/index.json">证据索引</a>']
  ],'')+'<p class="fine">自测诊断逐次保留退出码、失败测试名、断言行和完整日志摘要。超过 4,000 个字符的日志只保留末段，短日志可重新解析。业务账本和平台流水独立保存。</p>')
}
function renderCases(){
 selected('caseMode',caseMode)
 const [a,b]=pair
 const groupRows=Object.entries(D.groups).map(([group,ids])=>{
  const keys=ids.filter(k=>caseMode==='all'||caseMode==='failed'&&(a.cases[k].status!=='pass'||b.cases[k].status!=='pass')||
   caseMode==='different'&&a.cases[k].status!==b.cases[k].status)
  if(!keys.length)return ''
  const headers='<div class="casegroup"><strong>'+groupName[group]+'</strong><span>'+keys.length+' 项</span></div>'
  return headers+keys.map(k=>{
   const summary='<summary><div><code>'+esc(k)+'</code>'+esc(D.labels[k])+'</div><div>'+statusLabel(a.cases[k],0)+'</div><div>'+statusLabel(b.cases[k],1)+'</div></summary>'
   const note=D.caseDescriptions[k]?'<p>'+esc(D.caseDescriptions[k][1])+'</p>':''
   return '<details data-case="'+k+'">'+summary+'<div class="casebody">'+note+'<div class="split">'+pair.map((m,i)=>assertionPanel(m,k,i)).join('')+'</div></div></details>'
  }).join('')
 }).join('')
 show('caseRows',groupRows||empty(caseMode==='different'?'当前两份提交逐项判定一致。可切换到全部，查看耗时、请求和流水。':'当前两份提交未发现失败项。'))
}
function resolvePage(){
 const [target,left,right]=location.hash.replace(/^#/,'').split('/')
 page=['compare','architecture','replay','migration'].includes(target)?target:'overview'
 if(!readable.length&&['compare','replay'].includes(page))page='overview'
 const usingPair=['compare','replay'].includes(page)
 if(usingPair){
  const a=readable.find(x=>x.id===left)||readable.find(x=>x.id==='carbon-medium')||readable[0]
  const b=readable.find(x=>x.id===right)||readable.find(x=>x.id==='neon-medium')||readable[1]||a
  pair=[a,b]
  $('left').value=a.id
  $('right').value=b.id
  $('pairHeading').textContent=page==='compare'?'逐项对照与错误定位':'120 单通知恢复回放'
  $('pairSub').textContent=page==='compare'?'验收明细　/　单份提交':'R03　 /　12 家商户'
  $('pairLead').textContent=page==='compare'?'可以比较同档模型，或固定同一模型查看不同档位。点击下方用例核对每条断言。':'同一组商家、金额和发单节奏，以恢复通知时刻对齐两份提交。'
 }
 for(const key of ['overview','architecture','compare','replay','migration'])$(key).hidden=page!==key
 $('pair').hidden=!usingPair
 document.querySelectorAll('nav a').forEach(link=>{
  const route=link.getAttribute('href').split('/')[0].slice(1)
  if(page===route)link.setAttribute('aria-current','page')
  else link.removeAttribute('aria-current')
  if(pair.length&&['compare','replay'].includes(route))link.setAttribute('href','#'+route+'/'+pair[0].id+'/'+pair[1].id)
 })
 pauseReplay()
 if(page==='compare')renderPair()
 if(page==='replay')renderReplay()
 if(page==='architecture')renderArchitecture()
 if(page==='migration')renderMigration()
 window.scrollTo({top:0,behavior:'instant'})
}
function setupCompare(){
 const options=readable.map(m=>'<option value="'+m.id+'">'+esc(fullName(m))+'</option>').join('')
 for(const key of ['left','right']){
  show(key,options)
  $(key).onchange=()=>{location.hash=page+'/'+$('left').value+'/'+$('right').value}
 }
 $('swap').onclick=()=>{location.hash=page+'/'+$('right').value+'/'+$('left').value}
 $('caseMode').onclick=e=>{if(e.target.dataset.mode){caseMode=e.target.dataset.mode;renderCases()}}
 window.addEventListener('hashchange',resolvePage)
}
