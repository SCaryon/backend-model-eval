"use strict"
const D = JSON.parse(document.getElementById('data').textContent)
const $ = id=>document.getElementById(id)
const esc = s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))
const nice = n=>Number.isFinite(n)?n.toLocaleString('zh-CN'):'—'
const sec = (n,d=2)=>Number.isFinite(n)?(n/1000).toFixed(d)+' 秒':'—'
const effort = {low:'Low',medium:'Medium',high:'High',xhigh:'XHigh',max:'Max',ultra:'Ultra'}
const phases = {queued:'待开始',coding:'编码中',submitted:'已交付',testing:'验收中',probing:'自测复核中',done:'已核验',review:'待复核',unavailable:'未交付','build-failed':'构建未通过'}
const groupName={base:'基础业务',compat:'前后兼容',mixed:'交叉故障',isolation:'隔离验证'}
const results={pass:'通过',fail:'未通过',review:'待复核'}
const fullName=m=>m.name+' · '+effort[m.effort]
const short=m=>m.name.replace('Gemini 4 ','').replace(' Astra','')
const tone=m=>m.phase!=='done'?'review':m.business.pass===28?'pass':'fail'
const names=D.serviceNames
const ready=D.models.filter(m=>m.phase==='done')
const readable=D.models.filter(m=>m.cases)
const complete=ready.filter(m=>m.business.pass===28)
const all=D.models
const find=id=>all.find(m=>m.id===id)
const good=m=>m.phase==='done'
const hasReplay=m=>m?.cases?.R03?.status==='pass'
const recover=m=>hasReplay(m)?m.cases.R03.metrics.lastMS:null
const calls=m=>m?.cases?.R03?.metrics?.blocked
const passCount=k=>k?.total===k?.completed?k.pass+'/'+k.total:'—'
const probe=m=>m.probes?.reason||(m.probes?.rows?m.probes.count+'/8'+(m.probes.uncertain?' *':''):'—')
const evidencePath=m=>'../../runs/'+m.batch+'/'+m.id+'/'
const checkPath=(m,id)=>'../../runs/'+m.batch+'/'+m.round+'/'+m.id+'/'+id+'/'
const label=(state,body)=>'<span class="badge '+state+'">'+esc(body)+'</span>'
const head=(title,subtitle)=>'<div class="sectionhead"><div><h2>'+esc(title)+'</h2><p>'+esc(subtitle)+'</p></div></div>'
const table=(cols,rows,cls='')=>'<div class="scroll"><table class="'+cls+'"><thead><tr>'+cols.map(c=>'<th scope="col">'+c+'</th>').join('')+'</tr></thead><tbody class="striped">'+rows.map(row=>'<tr>'+row.map((c,i)=>'<td data-column="'+esc(cols[i].replace(/<[^>]*>/g,''))+'">'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
const side=i=>'<b class="side '+(i?'b':'a')+'">'+(i?'B':'A')+'</b>'
const empty=txt=>'<p class="notice">'+esc(txt)+'</p>'
const selected=(id,mode)=>Array.from($(id).querySelectorAll('button')).forEach(b=>b.setAttribute('aria-pressed',b.dataset.mode===mode?'true':'false'))
const show=(id,body)=>{$(id).innerHTML=body}
function renderIntro(){
 const n=D.tally
 $('stampText').textContent=D.release?'本机实测 · 已归档':'本机实测 · 进行中'
 $('lead').textContent='四款模型按同一份 Go 题面实现订单服务。每档独立编码一次，核对交易、异常处理、兼容性与恢复后的流水。'
 const cards=[
  ['完成验收',n.complete,'/ '+n.planned,'模型与推理档位组合'],
  ['原验收全通过',n.full,'/ '+n.complete,'每份提交覆盖 28 项'],
  ['合法请求误拒',nice(n.falseReject),'/ '+nice(n.allowed),'兼容性中的应放行请求'],
  ['非法请求放行',nice(n.unsafe),'/ '+nice(n.denied),'兼容性中的应拒绝请求']
 ]
 show('numbers',cards.map(([text,value,unit,detail])=>'<div><p>'+text+'</p><b>'+value+'<small>'+unit+'</small></b><p>'+detail+'</p></div>').join(''))
 const notes=D.notes||[]
 show('highlights',notes.map(([title,body],i)=>'<div><div class="index">0'+(i+1)+'</div><h3>'+esc(title)+'</h3><p>'+esc(body)+'</p></div>').join(''))
 show('families',head('同一模型升档后，哪些指标变了','按交付、回归测试和下游负载分别比较。同一档位每次只测一份提交，结果可能随重跑变化。')+
  '<div class="method">'+D.guidance.map(([title,body])=>{
   const [a,b]=['low','medium'].map(k=>readable.find(m=>m.name===title&&m.effort===k))
   return '<div><h3>'+esc(title)+'</h3><p>'+esc(body)+'</p>'+(a&&b?'<p class="fine"><a href="#compare/'+a.id+'/'+b.id+'">对照 Low 与 Medium →</a></p>':'')+'</div>'
  }).join('')+'</div>')
 show('legacy',head('原题补测 · 保留最初的 Astra 成绩','旧题只约定支付和确认发送空对象。用新版协议回放，仅作兼容性观察。')+
  '<p class="long">首轮两份 Medium 提交均通过原题 16 项。冻结源码后重放 8 组兼容性用例，各有 5 组符合新版约定。两份提交都会把带扩展的支付和确认拦成 422，也都接受了新版规定应拒绝的字符串 meta。新版本题面明确了可选字段和类型，正式对照全部重新编码。</p>'+
  '<p class="fine"><a href="../../runs/s1-101/round1/report.html">首轮交互报告 ↗</a>　<a href="../../runs/s1-101/compat-final/index.json">冻结代码补测记录 ↗</a>　<a href="../../runs/'+D.batches.agy+'/task/TASK.md">新版题面 ↗</a></p>')
}
function renderMatrix(mode){
 selected('matrixMode',mode)
 $('matrixNote').textContent=({business:'16 个基础项、8 组兼容性和 4 组交叉故障。原验收要求超时后立即重试成功，延后重试另列。',duration:'从启动编码命令到提交结束。包括推理、文件操作与本机自测，外部验收另计。',probes:'提交自带的测试对 8 种预置缺陷的稳定检出次数。仅作诊断，颜色仍表示原验收结果。',recover:'通知恢复后，收齐全部 120 笔有效回执所用时间。下行显示暂停期间的调用总数。',calls:'通知暂停 20 秒时被挡住的调用次数。下行显示恢复后的收齐时间，颜色仍表示原验收结果。'})[mode]
 const grid=names.map(name=>{
  const entry=all.find(m=>m.name===name)
  const row='<td><span class="family">'+esc(name)+'</span><small>'+esc(entry.tool==='agy'?'agy 1.5.32':'Codex CLI')+'</small></td>'
  return '<tr>'+row+D.efforts.map(level=>{
   const m=all.find(r=>r.name===name&&r.effort===level)
   if(!m)return '<td class="absent"><div class="cell" title="本机模型清单没有提供该档">—</div></td>'
   if(!m.cases)return '<td data-effort="'+effort[level]+'"><div class="cell">'+esc(phases[m.phase])+(m.reason?'<small>'+esc(m.reason)+'</small>':'')+'</div></td>'
   const measured={business:passCount(m.business),duration:sec(m.elapsedMS,1),probes:probe(m),recover:sec(recover(m),3),calls:nice(calls(m))+' 次'}
   const main=good(m)?measured[mode]:phases[m.phase]
   const detail=good(m)?({business:measured.duration,recover:measured.calls,calls:measured.recover}[mode]||'业务 '+passCount(m.business)):''
   const extra=good(m)&&mode==='business'?(m.probes?.count==null?measured.probes:'自测 '+measured.probes):''
   return '<td data-effort="'+effort[level]+'"><button class="cell '+tone(m)+'" data-model="'+m.id+'" aria-label="'+esc([fullName(m),main,detail,extra,'进入对照'].filter(Boolean).join('，'))+'"><b>'+esc(main)+'</b><small>'+esc(detail)+(extra?'<span class="also">'+esc(extra)+'</span>':'')+'</small></button></td>'
  }).join('')+'</tr>'
 }).join('')
 show('matrix','<table class="matrix"><thead><tr><th scope="col">模型 / 工具</th>'+D.efforts.map(k=>'<th scope="col">'+effort[k]+'</th>').join('')+'</tr></thead><tbody>'+grid+'</tbody></table>')
}
function renderBars(){
 const e=$('focusEffort').value
 const rows=ready.filter(m=>m.effort===e)
 if(!rows.length){show('bars',empty('该档暂无可比结果。'));return}
 const charts=[['开发用时',m=>m.elapsedMS,v=>sec(v,1)],['收齐 120 笔通知',recover,v=>sec(v,3)],['暂停期间通知调用',calls,v=>nice(v)+' 次']]
 const body=charts.map(([t,get,fmt])=>{
  const max=Math.max(1,...rows.map(x=>get(x)||0))
  return '<div><h3>'+t+'</h3>'+rows.map(m=>{
   const v=get(m),pct=v==null?0:v/max*100
   return '<div class="tracklabel"><span>'+short(m)+'</span><strong>'+(v==null?'—':fmt(v))+'</strong></div><div class="track"><i style="width:'+pct.toFixed(2)+'%"></i></div>'
  }).join('')+'</div>'
 }).join('')
 show('bars','<div class="bars">'+body+'</div><p class="fine">每张图以该档最大值定标。单机计时包含调度和平台等待，各厂商的档位名不对应相同计算预算。</p>')
}
function renderTable(){
 const key=$('sort').value
 const rank=m=>D.efforts.indexOf(m.effort)
 const value=m=>({elapsedMS:m.elapsedMS,blocked:calls(m),lastMS:recover(m),probe:m.probes?.count==null?null:-m.probes.count})[key]??Infinity
 const rows=[...all].sort((a,b)=>key==='name'?names.indexOf(a.name)-names.indexOf(b.name)||rank(a)-rank(b):
  key==='effort'?rank(a)-rank(b)||names.indexOf(a.name)-names.indexOf(b.name):value(a)-value(b))
 const cols=['提交','业务','基础','防御组','兼容','交叉','误拒','放行','自测检出','开发耗时','收齐通知','暂停调用','隔离']
 show('detail',table(cols,rows.map(m=>{
  const name=m.cases?'<button class="textlink" data-model="'+m.id+'">'+esc(fullName(m))+'</button>':esc(fullName(m))
  if(!good(m))return [name,label('review',phases[m.phase]),...Array(11).fill('—')]
  return [name,label(tone(m),passCount(m.business)),passCount(m.base),m.defenseGroups+'/6',passCount(m.compat),passCount(m.mixed),
   m.control.allow.falseReject+'/'+m.control.allow.total,m.control.deny.unsafeAccept+'/'+m.control.deny.total,esc(probe(m)),
   sec(m.elapsedMS,1),sec(recover(m),3),nice(calls(m)),passCount(m.isolation)]
 })))
}
function setupOverview(){
 renderIntro()
 renderMatrix('business')
 $('matrixMode').addEventListener('click',e=>{if(e.target.dataset.mode)renderMatrix(e.target.dataset.mode)})
 $('focusEffort').innerHTML=D.efforts.map(x=>'<option value="'+x+'">'+effort[x]+'</option>').join('')
 $('focusEffort').value='medium'
 $('focusEffort').onchange=renderBars
 renderBars()
 $('sort').onchange=renderTable
 renderTable()
 $('overview').addEventListener('click',e=>{
  const id=e.target.closest('[data-model]')?.dataset.model
  if(!id)return
  const a=find(id)
  const others=readable.filter(x=>x.id!==a.id)
  const b=others.find(x=>x.tool===a.tool&&x.effort===a.effort)||others.find(x=>x.name===a.name&&x.effort==='medium')||others.find(x=>x.effort===a.effort)||others[0]||a
  location.hash='compare/'+a.id+'/'+b.id
 })
}
