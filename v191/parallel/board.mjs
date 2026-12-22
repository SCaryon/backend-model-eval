import fs from 'node:fs'
import {join}from'node:path'
import {read,stamp}from'../runner/lib.mjs'
import {names,why}from'../report/data.mjs'
const state=(dir,p)=>join(dir,'progress',p)
const title=s=>s==='xhigh'?'XHigh':s.charAt(0).toUpperCase()+s.slice(1)
const participants={
 gemini:p=>'Gemini '+title(p.family),
 gpt:p=>'GPT '+p.model.slice(4).replace(/^6-/,'6.0-').split('-').map(title).join(' '),
 history:p=>'GPT '+p.model.slice(4).split('-').map(title).join(' ')
}
function status(v){
 if(v.delivered===true)return 'AC'
 if(v.delivered===null)return 'SYS'
 if(v.status==='timeout')return 'TLE'
 if(v.issues.some(k=>k.endsWith('-compile')))return 'CE'
 if(v.issues.includes('resource'))return 'RE'
 if(v.status==='scope')return 'RULE'
 if(v.status==='incomplete')return 'DNF'
 return 'WA'
}
function shot(dir,j){
 const p=join(dir,'submissions',j.id,'attempt.json')
 if(!fs.existsSync(p))return {s:j.history?'QUEUE':'WAIT'}
 const m=read(p),key=m.anonymous
 const f=state(dir,key+'.json')
 const done=fs.existsSync(f),v=done?read(f):null
 const s=v?status(v):fs.existsSync(state(dir,key+'.active'))?'RUN':m.sealedAt?'QUEUE':'DEV'
 const out={s,id:key,start:Date.parse(m.startedAt),end:m.sealedAt?Date.parse(m.endedAt):null,ms:m.elapsedMS??null}
 if(v){
  const record=read(join(dir,'evidence',key+'.json.gz'))
  const diag=join(dir,'supplement',key+'.json.gz'),result=join(dir,'supplement',key+'.json')
  let reason=why(v),run=record.exam
  if(fs.existsSync(result)){
   const {note}=read(result)
   run=read(diag)
   reason+='。另外复查原实现，'+note
  }
  const trace=run?.results?.flatMap(q=>q.stdout.split('\n')).join('\n')||''
  const hints=[
   ['entry for failed first read','通讯录首读失败，压缩包仍出现该通讯录的空文件'],
   ['wrong count {Missing 0}','元数据错误记录了这本通讯录，联系人数量为 0'],
   ['no incremental output','没有在读取大本通讯录时逐步写出 ZIP 数据'],
   ['partial pages lost','中途读取失败后先前的完整页未保留'],
   ['late transaction lost partner','迟到的开充记录丢失了原合作方关联或授权信息'],
   ['overlap/omission','分页出现记录重复或遗漏'],
   ['failed ZIP central directory','归档收尾写入失败时没有返回错误'],
   ['bad latest record','未正确同步最新消息的已读状态'],
   ['missing warning for actual tag','未在同一条警告中记录实际开充卡号'],
   ['duplicate or late receipt','重复或迟到回执错误改变了未读状态'],
   ['missing history','聊天室历史条数未达到约定'],
   ['borrowed unmatched','给不匹配的补报错误关联了预约']
  ].filter(([k])=>trace.includes(k)).map(q=>q[1])
  if(hints.length)reason+='。'+hints.join('，')
  Object.assign(out,{checked:Date.parse(record.finished),reason,extra:fs.existsSync(result)?run.results.length:0,tests:v.tests.length,regression:v.regression,
   count:Object.values(v.artifacts).reduce((n,x)=>n+x,0),verified:!!m.observed?.length&&m.observed.every(x=>x===j.model),
   rounds:(record.exam?.results.length||0)+(record.self?.results.length||0),transplant:record.backtest?.results.length||0})
 }
 return out
}
export function snapshot(base,final=false){
 const rows=[]
 let tasks
 for(const key of ['gemini','gpt','history']){
  const dir=join(base,key)
  if(!fs.existsSync(join(dir,'plan.json')))continue
  const plan=read(join(dir,'plan.json'))
  tasks??=plan.tasks
  for(const model of plan.models){
   const cells=tasks.map(t=>shot(dir,plan.jobs.find(j=>j.task===t&&j.model===model.model)))
   rows.push({id:model.model,name:participants[key](model),vendor:key==='gemini'?'Gemini':'GPT',effort:title(model.effort),history:key==='history',cells})
  }
 }
 const steps=[6,9].map(n=>join(base,'gemini','schedule-'+n+'.json')).filter(p=>fs.existsSync(p)).map(p=>Date.parse(read(p).starts))
 return {at:stamp(),final,tasks:tasks.map((id,i)=>({id,letter:'ABCDEF'[i],name:names[id]||id})),steps,rows}
}
export function standings(rows){
 const leaders=rows.map(r=>{
  const ac=r.cells.filter(x=>x.s==='AC')
  return {...r,solved:ac.length,total:ac.reduce((n,x)=>n+x.ms,0),attempts:r.cells.filter(c=>!!c.start).length,submitted:r.cells.filter(c=>!!c.end).length}
 }).sort((a,b)=>b.solved-a.solved||a.total-b.total||a.id.localeCompare(b.id))
 for(let i=0;i<leaders.length;i++){
  const p=leaders[i-1],r=leaders[i]
  r.rank=p&&p.solved===r.solved&&p.total===r.total?p.rank:i+1
 }
 return leaders
}
export function board(data){
 return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>后端工单评测 v1.9.1 · 实时滚榜</title>
 <style>
*{box-sizing:border-box}body{margin:0;background:#f3f5f6;color:#172d35;font:14px/1.5 system-ui,-apple-system,"PingFang SC",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:1450px;margin:auto;padding:20px 32px 45px}
header,nav,.bar,.actions,.badges,.live,footer{display:flex;align-items:center;gap:10px;flex-wrap:wrap}header,nav,footer,.bar{justify-content:space-between}
header{margin-bottom:14px;font-weight:600;letter-spacing:.02em}header small{color:#657785}
h1,h2,p{margin:0}h1{font-size:clamp(25px,3.3vw,40px);font-weight:680;line-height:1.22;letter-spacing:-.035em}h2{font-size:19px}
button,select,input{font:inherit;color:inherit;background:white;cursor:pointer;border:1px solid #cbd6dc;padding:7px 11px;border-radius:7px}
button:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #e4ac3d;outline-offset:2px}input{cursor:text;width:180px}
button:hover{border-color:#137b71}button:disabled{opacity:.44;cursor:default}small,.dim{color:#607784;font-size:12px}
.live{gap:7px;color:#106950}.dot{height:8px;width:8px;display:inline-block;border-radius:50%;background:#20af7a;box-shadow:0 0 0 4px #def2ea}
.hero{padding:19px 24px 16px;border-radius:15px;background:#122f39;color:white}
.hero .dim{color:#b5d0d4}.hero .bar{align-items:baseline}.hero button{background:#c4f5cb;border-color:transparent;color:#153e31;font-weight:600}
.stats{display:grid;grid-template-columns:1.2fr 1.4fr 1.1fr 1.3fr 1fr 1fr;gap:12px;margin-top:19px;align-items:end}
.stats span{font-size:12px;color:#aec8ce;white-space:nowrap}.stats b{display:block;font-size:31px;line-height:1.14;font-weight:630}
.stats em{font-size:15px;font-style:normal;color:#b0cbd2;font-weight:450}.stats .good b{color:#aef0b9}
.track{height:5px;display:flex;background:#446069;border-radius:6px;margin:16px 0 13px;overflow:hidden}.track i{transition:width .35s}
#news{font-size:14px;color:#ecf5f4;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}#news b{color:#b9f5c6}
nav{margin:14px 0 10px}.actions{gap:6px}.badges{gap:13px;font-size:12px}.key{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:4px}
.card{background:white;border:1px solid #dbe3e6;border-radius:12px;overflow:hidden}.scroll{overflow:auto;max-height:73vh}
table{border-spacing:0;table-layout:fixed;width:100%;min-width:1010px}th,td{text-align:center;padding:4px 4px;line-height:1.3;border-bottom:1px solid #edf1f3}
thead th{position:sticky;top:0;z-index:6;background:#e7edf0;white-space:nowrap;padding:10px 3px 8px;font-size:13px;font-weight:610}
thead small{display:block;margin-top:3px;font-weight:400;font-size:11px}
td{height:56px}.num{font-size:15px;color:#49606d;font-weight:600}.who{text-align:left;font-size:14px;font-weight:630;white-space:nowrap}
.who small{display:block;font-weight:440;margin-top:3px}.who em{font-size:10px;background:#f9e8cc;color:#8c5e12;font-style:normal;padding:1px 4px;border-radius:3px;margin-left:3px}
tbody tr{background:white}tbody tr:hover td,tbody tr:hover th{background:#f2f6f8}
thead th:first-child,tbody td:first-child{position:sticky;left:0;z-index:2;background:white}
.who{position:sticky;left:50px;z-index:2;background:white}
thead th:first-child,thead th.who{background:#e7edf0;z-index:8}
.pos{display:inline-grid;place-items:center;width:29px;height:29px;border-radius:50%}.r1{background:#ffedb1;color:#795208}.r2{background:#e6edf3;color:#374f69}.r3{background:#f8e4d7;color:#975629}
.solved{font-size:19px;color:#087347;font-weight:700}.sum{font-size:13px}
.cell{display:block;width:100%;min-height:44px;padding:4px 0;border:1px solid transparent;border-radius:6px;font-size:13px;font-weight:680;line-height:1.2}
.cell span{display:block;font-size:11px;font-weight:450;margin-top:3px}
.AC{background:#d9f2e4;color:#056540}.first{background:#08794d;color:#fff}.WA,.TLE,.RE,.RULE,.CE,.DNF{background:#fde1dc;color:#a13421}
.SYS{background:#ede5f6;color:#6d4399}.RUN{background:#cfe9fc;color:#15568d}.DEV{background:#fff0ce;color:#8b5910}.QUEUE{background:#e5eaf9;color:#505d9b}.WAIT{background:#f3f5f7;color:#91a0aa}
.cell:hover{box-shadow:inset 0 0 0 2px #31535f}
#explain{margin-top:9px}footer{margin:15px 0}footer small{max-width:81ch}a{color:#106452}
dialog{color:inherit;border:1px solid #c5d0d1;border-radius:16px;width:min(94%,495px);padding:23px;box-shadow:0 17px 70px #17344738}dialog::backdrop{background:#10263255}
dialog p{margin:10px 0;overflow-wrap:anywhere}#details small{display:block;overflow-wrap:anywhere}.new{animation:flash .8s ease}
@keyframes flash{0%{box-shadow:inset 0 0 0 3px #efbe54}100%{box-shadow:inset 0 0 0 0 #efbe54}}
@media(max-width:760px){main{padding:12px 10px}header{font-size:13px}.hero{padding:15px}.hero .bar{align-items:center}.stats{grid-template-columns:repeat(3,1fr);gap:11px}.stats b{font-size:25px}nav{gap:10px}.actions{width:100%}input{width:135px;flex-grow:1}select,button{font-size:13px;padding:7px}table{min-width:965px}.badges{gap:7px}.who{font-size:13px}.scroll{max-height:76vh}}
@media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
</style></head><body><main>
<header><div>后端工单评测　<small>v1.9.1　/　Go</small></div><div class="live"><i class="dot"></i><span id="live"></span></div></header>
<section class="hero"><div class="bar"><h1>Gemini × GPT　工单总榜</h1><div class="actions"><button id="replay">▶ 滚榜回放</button><button id="resume" hidden>返回实时</button></div></div>
<div class="stats" id="stats"></div><div class="track"><i id="good" style="background:#89e3aa"></i><i id="bad" style="background:#ff897a"></i><i id="checking" style="background:#8ec6fd"></i><i id="working" style="background:#f6ce79"></i></div>
<div id="news"></div></section>
<nav><div class="actions"><select id="vendor" aria-label="厂商"><option value="">全部厂商</option><option>Gemini</option><option>GPT</option></select>
<select id="effort" aria-label="思考档位"><option value="">全部档位</option><option>Low</option><option>Medium</option><option>High</option><option>XHigh</option></select>
<select id="origin" aria-label="来源"><option value="">全部来源</option><option value="new">本轮新测</option><option value="history">历史复验</option></select>
<input type="search" id="search" placeholder="搜索型号" aria-label="搜索型号"><button id="clear">重置</button></div>
<div id="show" class="dim"></div></nav>
<div class="card"><div class="scroll" id="scroll"><table><colgroup><col style="width:50px"><col style="width:175px"><col style="width:54px"><col style="width:85px"><col style="width:58px"><col span="6"></colgroup><thead id="head"></thead><tbody id="grid"></tbody></table></div></div>
<footer><div class="badges"><span><i class="key first"></i>首个 AC</span><span><i class="key AC"></i>AC 通过</span><span><i class="key WA"></i>未通过</span><span><i class="key RUN"></i>验收中</span><span><i class="key QUEUE"></i>待验收</span><span><i class="key DEV"></i>开发中</span><span><i class="key SYS"></i>工具异常</span></div><span class="dim">点击任一题格查看用时、判因和检验次数</span></footer>
<p class="dim">每个档位每题只有一次独立开发机会。尝试数按已启动的正式开发累计，AC 用时为已通过各题的开发耗时之和，不含排队和验收。先按 AC 数降序，同分按 AC 总用时升序，同分同用时并列。深绿色标记本轮首次验收通过的提交。筛选保留总榜名次。</p>
<p class="dim" id="explain">两份 Astra 档位用历史代码按本次规则重新验收。不同客户端、开发并发和历史环境下的用时只用于滚榜展示。尚未完成的任务不算失败，实时次序不代表模型通用能力。中途新增的 GPT 档位已与 Gemini 同榜显示。</p><p id="links"></p>
</main>
<dialog id="details"><div class="bar"><h2 id="detailname"></h2><button id="close">关闭</button></div><div id="why"></div></dialog>
<script id="initial" type="application/json">${JSON.stringify(data).replaceAll('<','\\u003c')}</script>
<script>${standings.toString()}
(${client.toString()})()</script></body></html>`
}

function client(){
 const $=id=>document.getElementById(id)
 const fmt=ms=>{if(ms==null)return '—';const v=Math.floor(ms/1000),mm=Math.floor(v/60),ss=v%60;return String(mm).padStart(2,'0')+':'+String(ss).padStart(2,'0')}
 const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
 let latest=JSON.parse($('initial').textContent),play=null,timer=null,selected=null
 const states={AC:'通过',CE:'编译失败',RE:'资源限制',WA:'未通过',DNF:'未交付',RULE:'不合规',SYS:'工具异常',TLE:'超时',WAIT:'排队',RUN:'验收中',DEV:'开发中',QUEUE:'待验收'}
 function events(d){
  return d.rows.flatMap(r=>r.cells.map((x,i)=>({x,i,r}))).filter(o=>o.x.checked).sort((a,b)=>a.x.checked-b.x.checked)
 }
 function details(){
  if(!selected)return
  const [id,i]=selected,d=play?.data||latest,r=d.rows.find(q=>q.id===id),t=d.tasks[i],c=r.cells[i]
  $('detailname').textContent=r.name+' '+r.effort
  const regress={untested:'未运行',incompatible:'移植不兼容',reproduced:'在旧版复现',inconclusive:'无法归因','not-reproduced':'在旧版仍通过'}
  const duration=c.ms??(c.start?Math.max(0,Date.now()-c.start):null)
  const stage=r.history?'历史复验':r.vendor==='Gemini'?['3','6','9'][d.steps.filter(x=>x<=c.start).length]+' 路启动':'GPT Medium'
  $('why').innerHTML='<p><b>'+t.letter+' · '+t.name+'　'+states[c.s]+'</b></p><p>正式尝试 '+Number(!!c.start)+' / 1　开发用时 '+fmt(duration)+'　'+stage+'</p>'+(c.checked?'<p>'+esc(c.reason)+'</p><p>主验收执行 '+c.rounds+' 次'+(c.extra?'　·　补充验收 '+c.extra+' 次':'')+'　·　新增测试 '+c.tests+' 个<br>测试移植 '+esc(regress[c.regression])+'　·　构建残留 '+c.count+' 项</p><small>'+esc(id)+'　'+(c.verified?'客户端型号已核对':'无匹配的客户端回传')+'</small><small>匿名号 '+esc(c.id)+'</small>':'<p>验收完成后显示具体结果。</p>')
 }
 function draw(d,animate=true){
  const list=standings(d.rows),all=list.flatMap(r=>r.cells)
  const count=s=>all.filter(x=>x.s===s).length
  const fail=all.filter(x=>x.checked&&!['AC','SYS'].includes(x.s)).length
  const judged=all.filter(c=>c.checked).length,submitted=all.filter(c=>c.end).length
  const stat=(k,n,f='',g=false)=>'<div '+(g?'class="good"':'')+'><span>'+k+'</span><b>'+n+'<em>'+f+'</em></b></div>'
  $('stats').innerHTML=stat('参赛档位',list.length)+stat('正式交卷',submitted,' / '+all.length)+stat('已验收',judged)+stat('通过 AC',count('AC'),'',true)+stat('未通过',fail)+stat('工具异常',count('SYS'))
  for(const [id,n]of Object.entries({good:count('AC'),bad:fail,checking:count('RUN')+count('QUEUE'),working:count('DEV')}))$(id).style.width=n/all.length*100+'%'
  $('live').textContent=play?'滚榜回放　'+play.n+' / '+play.entries.length:(d.final?'已完赛':'实时更新')+'　'+new Date(d.at).toLocaleTimeString('zh-CN',{hour12:false})
  $('show').textContent='开发中 '+count('DEV')+'　验收中 '+count('RUN')+'　待验收 '+count('QUEUE')+'　排队 '+count('WAIT')
  const sorted=events(d),ev=sorted.at(-1)
  $('news').innerHTML=ev?'<b>最新判定</b>　'+esc(ev.r.name+' '+ev.r.effort)+'　'+d.tasks[ev.i].letter+' · '+d.tasks[ev.i].name+'　'+ev.x.s+'　'+fmt(ev.x.ms):'等待首份判定'
  const first=d.tasks.map((_,i)=>sorted.find(x=>x.i===i&&x.x.s==='AC'&&!x.r.history)?.r.id)
  $('head').innerHTML='<tr><th>名次</th><th class="who">型号与档位</th><th>AC</th><th>AC 总用时<small>分:秒</small></th><th>尝试</th>'+d.tasks.map((t,i)=>'<th>'+t.letter+' '+t.name+'<small>'+list.filter(r=>r.cells[i].s==='AC').length+' AC</small></th>').join('')+'</tr>'
  const filtered=list.filter(r=>(!$('vendor').value||r.vendor===$('vendor').value)&&(!$('effort').value||r.effort===$('effort').value)&&(!$('origin').value||r.history===($('origin').value==='history'))&&r.name.toLowerCase().includes($('search').value.trim().toLowerCase()))
  const grid=$('grid'),before=new Map([...grid.querySelectorAll('tr[data-id]')].map(tr=>[tr.dataset.id,{y:tr.getBoundingClientRect().top,states:[...tr.querySelectorAll('button')].map(b=>b.dataset.s)}]))
  grid.innerHTML=filtered.map(r=>{
   const cells=r.cells.map((x,i)=>{
    const done=!!x.checked
    const main=done?x.s:states[x.s]
    const time=x.ms??(x.start?Math.max(0,Date.now()-x.start):null)
    const sub=x.start?'1 次 · '+fmt(time):'0 次'
    const changed=animate&&before.has(r.id)&&before.get(r.id).states[i]!==x.s
    return '<td><button data-i="'+i+'" data-s="'+x.s+'" class="cell '+x.s+(r.id===first[i]?' first':'')+(changed?' new':'')+'" title="'+esc(x.reason||states[x.s])+'">'+main+'<span>'+sub+'</span></button></td>'
   }).join('')
   return '<tr data-id="'+esc(r.id)+'"><td class="num"><span class="pos '+(r.solved?'r'+r.rank:'')+'">'+(r.solved?r.rank:'—')+'</span></td><th class="who">'+esc(r.name)+(r.history?' <em>复验</em>':'')+'<small>'+r.effort+'　·　交卷 '+r.submitted+'/6</small></th><td class="solved">'+r.solved+'</td><td class="sum">'+(r.solved?fmt(r.total):'—')+'</td><td>'+r.attempts+'</td>'+cells+'</tr>'
  }).join('')||'<tr><td colspan="11">没有匹配的型号</td></tr>'
  if(animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
   for(const tr of grid.querySelectorAll('tr[data-id]')){
    const prev=before.get(tr.dataset.id)
    if(!prev)continue
    const dy=prev.y-tr.getBoundingClientRect().top
    if(dy)tr.animate([{transform:'translateY('+dy+'px)'},{transform:'translateY(0px)'}],{duration:570,easing:'cubic-bezier(.2,.65,.23,1)'})
   }
  }
  if($('details').open)details()
 }
 $('grid').onclick=e=>{
  const b=e.target.closest('button[data-i]')
  if(!b)return
  selected=[b.closest('tr').dataset.id,Number(b.dataset.i)]
  details();$('details').showModal()
 }
 $('close').onclick=()=>$('details').close()
 for(const k of ['vendor','effort','origin','search'])$(k).oninput=()=>draw(play?.data||latest,false)
 $('clear').onclick=()=>{for(const k of ['vendor','effort','origin','search'])$(k).value='';draw(play?.data||latest,false)}
 function resume(){
  clearInterval(timer);timer=null;play=null
  $('replay').textContent='▶ 滚榜回放';$('resume').hidden=true;draw(latest)
 }
 function step(){
  if(!play)return
  const entry=play.entries[play.n++]
  if(!entry){resume();return}
  const r=play.data.rows.find(x=>x.id===entry.r.id)
  r.cells[entry.i]=entry.x
  draw(play.data)
 }
 $('replay').onclick=()=>{
  if(timer){clearInterval(timer);timer=null;$('replay').textContent='▶ 继续回放';return}
  if(!play){
   const entries=events(latest)
   if(!entries.length)return
   const data=JSON.parse(JSON.stringify(latest))
   for(const r of data.rows)r.cells=r.cells.map(c=>c.checked?{s:'QUEUE',ms:c.ms,start:c.start,end:c.end}:c)
   play={n:0,entries,data};$('resume').hidden=false;draw(data,false)
  }
  $('replay').textContent='Ⅱ 暂停回放'
  timer=setInterval(step,840)
 }
 $('resume').onclick=resume
 window.updateScoreboard=d=>{
  if(d.at<latest.at)return
  latest=d
  if(!play)draw(latest)
 }
 function poll(){
  if(latest.final)return
  const sc=document.createElement('script')
  sc.onload=()=>{sc.remove();setTimeout(poll,5500)}
  sc.onerror=()=>{sc.remove();if(!play&&Date.now()-Date.parse(latest.at)>30000)location.reload();else setTimeout(poll,7000)}
  sc.src='./score-191-live.js?t='+Date.now()
  document.body.append(sc)
 }
 draw(latest,false)
 if(!latest.final)setTimeout(poll,4000)
}
