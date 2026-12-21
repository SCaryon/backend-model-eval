// Self-contained, no requests, no analytics.
export function page(d){
 const content=JSON.stringify({profiles:d.profiles,labels:d.labels,tasks:d.tasks,cli:d.cli,identity:d.verified,total:d.all}).replaceAll('<','\\u003c')
 return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Gemini · 六张 Go 工单</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f7f6f2;color:#163338;font:15px/1.58 system-ui,"PingFang SC",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:1190px;margin:auto;padding:28px 36px 55px}
header,nav,footer,.between{display:flex;justify-content:space-between;align-items:center;gap:9px;flex-wrap:wrap}
header{border-bottom:1px solid #95aba9;padding-bottom:11px}a{color:#16635b}
h1,h2,p{margin:0}h1{font-size:clamp(30px,4.4vw,50px);line-height:1.18;letter-spacing:-.045em;margin:25px 0 12px}
h2{font-size:20px;letter-spacing:-.015em}.dim,small{font-size:13px;color:#556f71}
button,select{cursor:pointer;color:inherit;font:inherit;padding:6px 11px;border:1px solid #c1ceca;background:#fff;border-radius:7px}
button:focus-visible,select:focus-visible,a:focus-visible{outline:3px solid #dc833f}
nav{margin:20px 0 10px}nav div{display:flex;gap:4px;flex-wrap:wrap}button[aria-pressed=true]{background:#1a4546;color:white;border-color:#1a4546}
.panel{background:#163e40;color:#fff;padding:19px 25px 22px;border-radius:14px;margin-top:20px}
.panel small{color:#c4dad6}.compare{display:grid;grid-template-columns:3fr 1.75fr 3fr;gap:15px;align-items:end;margin:13px 0}
.panel select{width:100%;background:#244e4e;color:white;border-color:#759593}.mid{text-align:center;font-size:14px}
strong{font-size:38px;font-weight:650;line-height:1.2;margin-right:5px}.big{font-size:24px;font-weight:700;color:#b9edc9}
#lead{border-top:1px solid #416363;padding-top:12px}.grid{overflow:auto;border:1px solid #c4cfcc;border-radius:10px;margin-bottom:12px}
table{border-spacing:0;min-width:830px;width:100%;font-size:14px}th,td{text-align:center;padding:7px 6px;border-bottom:1px solid #dbe3df;white-space:nowrap}
thead th{background:#deebe6;font-weight:550}tbody th,thead th:first-child{position:sticky;left:0;text-align:left;padding-left:12px}tbody th,tbody td{background:#fff}
tbody tr.group td,tbody tr.group th{border-top:2px solid #afc2bd}
td button{border-radius:5px;padding:4px 10px;border:0;font-size:13px;width:100%}
.p{background:#ddefe0;color:#10513c}.f{background:#f9e4d6;color:#913917}.m{background:#e4e7e8;color:#53606a}
td button[aria-current=true]{box-shadow:inset 0 0 0 2px #0e3841}
article{padding:17px 20px;background:#fff;border-radius:10px;border:1px solid #cad4d2}
article p,section p{margin:6px 0;overflow-wrap:anywhere}footer{border-top:1px solid #b9c9c6;margin-top:22px;padding-top:11px}
@media(max-width:660px){main{padding:16px 13px}h1{font-size:30px}.panel{padding:15px}.compare{grid-template-columns:1fr 1fr;gap:8px}.mid{grid-column:span 2;grid-row:2}.panel select{padding:5px;font-size:14px}strong{font-size:30px}button{font-size:13px;padding:5px 9px}header{font-size:13px}small,.dim{font-size:12px}}
</style></head><body><main>
<header><b>后端模型评测　/　v1.9.1</b><span class="dim">Go 历史工单 · 单次独立开发 · 每题限时 45 分钟</span></header>
<h1>Gemini 能独立交付哪几张工单？</h1>
<p>四个系列，15 个可选档位，每档做相同的六张题。代码验收与目录规范分别统计。缺失单列。</p>
<section class="panel"><div class="between"><h2>同题配对</h2><small>选择档位，比较双方都有有效记录的工单</small></div>
<div class="compare"><div><select aria-label="左侧档位" id="a"></select><div id="an"></div></div>
<div class="mid" id="delta"></div><div><select aria-label="右侧档位" id="b"></select><div id="bn"></div></div></div>
<p id="lead" aria-live="polite"></p></section>
<nav><div id="efforts" aria-label="按思考档位筛选"></div><span class="dim">点选结果查看验收依据　·　小屏可横向滑动</span></nav>
<div class="grid"><table><thead id="cols"></thead><tbody id="body"></tbody></table></div>
<article id="detail" aria-live="polite"></article>
<section class="dim"><p>绿格通过，橙格需返工，灰格表示工具、额度或路由异常。构建残留列单独统计产生缓存、测试程序或日志的有效尝试数。移植检出只计能归因于本次新增测试的旧版失败。</p>
<p>五个开源项目的包级摘录，两张预约题来自同一项目。业务数据为合成，未连接生产服务。未测维护者合并或实际返工工时。每格一次，不能据此确定通用能力等级。</p><p id="scope"></p></section>
<footer><a href="README.md">结果与限制</a><a href="trials.csv">逐份记录</a><a href="pairs.csv">配对明细</a><a href="summary.json">汇总数据</a></footer>
</main><script type="application/json" id="data">${content}</script><script>(${interact.toString()})()</script></body></html>`
}
function interact(){
 const $=id=>document.getElementById(id)
 const d=JSON.parse($('data').textContent),ps=d.profiles
 const name=t=>d.labels[t]||t
 const text=(tag,body)=>{const e=document.createElement(tag);e.textContent=body;return e}
 const label=x=>x.delivered===null?'缺失':x.delivered?'通过':'返工'
 const fmt=v=>v===null?'—':Math.round(v)+' 秒'
 for(const k of ['a','b']){
  for(const [i,p] of ps.entries())$(k).add(new Option(p.label,i))
  $(k).onchange=compare
 }
 const complete=ps.filter(p=>p.count===d.tasks.length)
 const same=complete.filter(p=>p.family==='neon')
 $('a').value=Math.max(0,ps.indexOf(same[0]||ps[0]))
 $('b').value=Math.max(0,ps.indexOf(same.at(-1)||ps[1]))
 if($('a').value===$('b').value)$('b').value=(Number($('a').value)+1)%ps.length
 function compare(){
  const a=ps[$('a').value],b=ps[$('b').value]
  const valid=a.cells.map((x,i)=>[x,b.cells[i]]).filter(([x,y])=>x.delivered!==null&&y.delivered!==null)
  const n=valid.length,counts=[0,1].map(i=>valid.filter(pair=>pair[i].delivered).length)
  for(const [i,id]of ['an','bn'].entries())$(id).replaceChildren(text('strong',String(counts[i])),text('small','/ '+n+' 张'))
  const k=counts[1]-counts[0]
  $('delta').replaceChildren(text('div','右侧净增'),text('div',n?((k>0?'+':'')+k+' 张'):'无配对'))
  $('delta').lastChild.className='big'
  const only=i=>valid.filter(pair=>pair[i].delivered&&!pair[1-i].delivered).map(pair=>name(pair[i].task))
  const aOnly=only(0),bOnly=only(1)
  $('lead').textContent=!n?'没有可比较的完整配对。':a.label===b.label?'左右选择了同一档位。':
   (!aOnly.length&&!bOnly.length?'可比较的题上，双方通过了相同的工单。':
    '仅左侧通过 '+(aOnly.join('、')||'无')+'。仅右侧通过 '+(bOnly.join('、')||'无')+'。')+
   '双方都过 '+(counts[0]-aOnly.length)+' 张，都需返工 '+(n-counts[0]-bOnly.length)+' 张，缺失 '+(d.tasks.length-n)+' 张。'
 }
 compare()
 const hdr=document.createElement('tr')
 for(const k of ['型号与档位','代码通过',...d.tasks.map(name),'构建残留','移植检出','中位用时'])hdr.append(text('th',k))
 $('cols').append(hdr)
 function select(p,x,button){
  for(const b of $('body').querySelectorAll('button'))b.removeAttribute('aria-current')
  button.setAttribute('aria-current','true')
  $('detail').replaceChildren(text('h2',p.label+' · '+name(x.task)+' · '+label(x)),
   text('p',x.detail+'。开发用时 '+fmt(x.seconds)+'，稳定新增测试 '+x.newTests+' 项。'),
   text('p','目录中识别的构建产物 '+Object.values(x.artifacts).reduce((a,n)=>a+n,0)+' 个。旧版测试移植结果 '+({incompatible:'编译不兼容',reproduced:'触发失败','not-reproduced':'旧版仍通过',untested:'未执行',inconclusive:'无法归因'}[x.regression]||'未知')+'。'),
   text('small',x.model+'　'+x.anonymous))
 }
 function render(key){
  $('body').replaceChildren()
  for(const e of $('efforts').children)e.setAttribute('aria-pressed',e.value===key)
  let last=''
  for(const p of ps.filter(p=>key==='all'||p.effort===key)){
   const tr=document.createElement('tr')
   if(last&&last!==p.family)tr.className='group'
   last=p.family
   tr.append(text('th',p.label),text('td',p.passed+'/'+p.count))
   for(const x of p.cells){
    const btn=text('button',label(x))
    btn.className=x.delivered===null?'m':x.delivered?'p':'f'
    btn.setAttribute('aria-label',p.label+' '+name(x.task)+' '+label(x))
    btn.onclick=()=>{select(p,x,btn);$('detail').scrollIntoView({block:'nearest'})}
    const td=document.createElement('td')
    td.append(btn);tr.append(td)
   }
   tr.append(text('td',p.residue+'/'+p.count),text('td',p.reproduced+'/'+p.transplanted),text('td',fmt(p.fast)))
   $('body').append(tr)
  }
  const first=ps.find(p=>key==='all'||p.effort===key)
  const i=first.cells.findIndex(c=>c.delivered===false)
  select(first,first.cells[Math.max(i,0)],$('body').querySelectorAll('button')[Math.max(i,0)])
 }
 for(const [k,v]of Object.entries({all:'全部',low:'Low',medium:'Medium',high:'High',xhigh:'XHigh'})){
  const button=text('button',v);button.value=k;button.onclick=()=>render(k);$('efforts').append(button)
 }
 $('scope').textContent='agy '+d.cli+'　·　'+d.identity+'/'+d.total+' 份客户端回传型号与请求一致。'
 render('all')
}
