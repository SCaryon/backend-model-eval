// The audience page embeds the aggregate and runs offline.
export function page(d){
 return `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>六张工单 · 两代 Astra 的首次交付</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#172d32;background:#f4f2ec;font:16px/1.65 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:1090px;margin:auto;padding:26px 42px 62px}header,.controls,.between,.votes{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}
header{border-bottom:1px solid #95a09b;padding-bottom:13px} .eyebrow,small,.small{font-size:13px;letter-spacing:.03em;color:#496164}a{color:#14635c;text-underline-offset:3px}
h1,h2,h3,p{margin:0}h1{font-size:clamp(29px,4vw,49px);line-height:1.22;letter-spacing:-.045em;margin:26px 0 8px}h2{font-size:23px;line-height:1.35}
.controls{margin:21px 0 16px}.switch{display:flex;gap:3px;padding:3px;background:#e2e8e1;border-radius:10px}
select{font:inherit;color:#163b3b;border:1px solid #a7b4af;border-radius:8px;background:#fffefa;padding:8px 10px;font-size:14px;max-width:100%}button{font:inherit;color:inherit;cursor:pointer;background:none;border:0;border-radius:8px;padding:8px 16px;font-weight:600;font-size:15px}
button:focus-visible,a:focus-visible{outline:3px solid #ed9b4f;outline-offset:3px}button[aria-pressed=true]{color:#fff;background:#164848}
.hero{background:#163b3b;color:white;border-radius:18px;padding:22px 29px}.hero .small{color:#c3d5cd}.scores{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:9%;padding:8px 0 13px}
.scores b{font-size:clamp(52px,7vw,82px);line-height:1.04;letter-spacing:-.07em}.scores em{font-weight:400;color:#cadace;font-style:normal;font-size:22px;margin-left:12px}
.score:last-child b{color:#b9ebbd}.track{display:flex;gap:5px;padding-top:13px}.track i{height:7px;display:block;border-radius:3px;flex:1;background:#51706c}
.track i.on{background:#cee2dc}.score:last-child .track i.on{background:#b9ebbd}
.net{text-align:center;min-width:108px}.net strong{font-size:27px;display:block}
.votes{border-top:1px solid #416260;padding-top:14px;font-size:14px;gap:6px}.votes b{font-size:17px}
#verdict{padding:15px 0 25px;font-weight:600}.list{margin:12px 0 0;border-top:1px solid #a7b4af}
.row{display:grid;width:100%;align-items:center;text-align:left;gap:12px;grid-template-columns:60px 1fr 130px 130px 19px;border-bottom:1px solid #c8d2cb;border-radius:0;padding:11px 9px}
.row:not(.head):hover,.row.active{background:#e2ebe3}.row.active{box-shadow:inset 3px 0 #176259}.row.head{font-size:12px;color:#52706d;padding-block:7px}
.code{font:600 13px ui-monospace,monospace}.passed{color:#036451}.failed{color:#974019}.missing{color:#555}.status{font-weight:600}.status small{display:block;font-size:12px;font-weight:400}
article{margin-top:17px;padding:19px 24px;background:#fffefa;border:1px solid #d1d9d1;border-radius:12px}article p{margin-top:6px}.detail{display:grid;grid-template-columns:1fr 1fr;gap:20px;border-top:1px solid #d3ded7;margin-top:13px;padding-top:13px;overflow-wrap:anywhere}
footer{margin-top:24px;padding-top:13px;border-top:1px solid #a7b4af}footer p{margin:7px 0}.legend{font-size:13px;color:#4e6564}
@media(max-width:680px){main{padding:18px 15px 35px}header{gap:4px}h1{margin-top:20px}.row{gap:8px;grid-template-columns:1fr 68px 68px 9px;padding:11px 5px}.code{display:none}.row span{font-size:14px}.row.head span{font-size:12px}.hero{padding:18px 15px}.controls{gap:8px}.scores{gap:4%}.controls select{width:100%}.controls .switch{width:100%}.controls .switch button{flex:auto}.scores b{font-size:51px}.scores em{font-size:16px;margin-left:5px}.net{min-width:52px}.net strong{font-size:20px}.score{font-size:12px}.votes{display:grid;grid-template-columns:1fr 1fr;font-size:13px}.track{gap:2px}article{padding:14px}.detail{grid-template-columns:1fr;gap:12px}button{padding:7px 12px}.between{gap:5px}}
@media print{body{background:white}main{padding:12px}button{color:inherit}.hero{print-color-adjust:exact}article{break-inside:avoid}}
</style>
<main>
<header><b>后端模型评测　/　v1.9 试点</b><span class="eyebrow">5 个项目　·　6 张工单　·　24 次开发</span></header>
<h1>换一代模型，能多交付几张工单？</h1>
<p>同一份 Go 代码，每题每档独立开发一次，限时 45 分钟。原始交付计入目录残留，另验只看去除构建产物后的代码。</p>
<div class="controls">
<div class="switch" aria-label="选择思考强度"><button id="high" aria-pressed="true">换代 · High</button><button id="medium" aria-pressed="false">换代 · Medium</button></div>
<select id="contrast" aria-label="其他配对"><option value="" disabled selected>更多比较</option><option value="2">6.2　Medium → High</option><option value="3">6.3　Medium → High</option><option value="4">6.2 High → 6.3 Medium</option></select>
<div class="switch" aria-label="选择统计口径"><button id="primary" aria-pressed="true">原始交付</button><button id="clean" aria-pressed="false">去除构建产物后</button></div>
</div>
<section class="hero" aria-live="polite"><div class="small" id="scope"></div><div class="scores" id="scores"></div><div class="votes" id="votes"></div></section>
<p id="verdict"></p>
<div class="between"><h2>逐张看交付结果</h2><span class="legend">点选一行看具体业务后果。秒数为开发等待。</span></div>
<div id="list" class="list"></div>
<article aria-live="polite" id="detail"></article>
<footer class="small">
<p id="note"></p>
<p>五个公开项目的历史代码摘录，两张预约工单来自同一项目。合成业务数据，未接入生产服务。没有人类合并评审或实际返工工时。只描述这批工单，不能据此宣布通用提升率、稳定难度上限或默认选型。</p>
<p>按 CLI 请求型号分组。<span id="source"></span> <a href="README.md">完整报告</a>　<a href="trials.csv">逐份记录</a>　<a href="pairs.csv">升档与换代</a>　<a href="review.md">开发者复核</a>　<a href="assessment.md">评审复核</a></p>
</footer></main>
<script id="raw" type="application/json">${JSON.stringify(d).replaceAll('<','\\u003c')}</script>
<script>(${show.toString()})()</script></html>`
}
function show(){
 const $=id=>document.getElementById(id),d=JSON.parse($('raw').textContent)
 const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
 let mode=0,clean=false,active
 const click=(key,apply)=>$(key).addEventListener('click',()=>{apply();active=null;draw()})
 click('high',()=>mode=0);click('medium',()=>mode=1)
 $('contrast').onchange=e=>{mode=Number(e.target.value);active=null;draw()}
 click('primary',()=>clean=false);click('clean',()=>clean=true)
 const mark=v=>v===null?'缺失':v?'通过':'返工'
 function score(name,value,n){
  const ticks=Array.from({length:n},(_,i)=>'<i class="'+(i<value?'on':'')+'"></i>').join('')
  return '<div class="score">'+esc(name)+'<div><b>'+value+'</b><em>/ '+n+'</em></div><div class="track">'+ticks+'</div></div>'
 }
 const count=(name,n)=>'<span>'+name+'　<b>'+n+'</b></span>'
 function draw(){
  for(const [id,pressed] of Object.entries({high:mode===0,medium:mode===1,primary:!clean,clean}))$(id).setAttribute('aria-pressed',pressed)
  const p=(clean?d.diagnosticPairs:d.pairs)[mode],k=p.buckets
  $('contrast').value=mode<2?'':String(mode)
  const left=d.profiles[p.left],right=d.profiles[p.right]
  const alt=d.diagnosticPairs[mode]
  const times=[p.left,p.right].map(id=>d.summary.find(x=>x.profile===id).seconds.toFixed(1))
  $('scope').textContent=(clean?'去除构建产物后':'按原始目录交付')+'　·　'+p.name
  const diff=p.delta===null?'缺失':(p.delta>0?'+':'')+p.delta+' 张'
  $('scores').innerHTML=score(d.profiles[p.left],p.a,p.n)+'<div class="net"><div class="small">净变化</div><strong>'+diff+'</strong></div>'+score(d.profiles[p.right],p.b,p.n)
  $('votes').innerHTML=count('都通过',k.both.length)+count('仅后者通过',k.gain.length)+count('仅前者通过',k.lost.length)+count('都要返工',k.neither.length)+(k.missing.length?count('缺失',k.missing.length):'')
  const names=items=>items.map(x=>d.tasks.find(q=>q.task===x).title).join('、')
  const sentences=[]
  if(k.gain.length)sentences.push('只有 '+right+' 通过了'+names(k.gain)+'。')
  if(k.lost.length)sentences.push('只有 '+left+' 通过了'+names(k.lost)+'。')
  if(!sentences.length)sentences.push(p.n?'这批可配对的工单没有分出高下。':'没有可比较的完整配对。')
  if(clean)sentences.push('这是另验结果，未改模型代码。')
  else{
   const removed=d.records.filter(x=>x.diagnostic&&[p.left,p.right].includes(x.profile)).length
   if(removed)sentences.push(removed+' 份原判返工的原因是目录有构建产物。去除后，'+left+' 通过 '+alt.a+'/'+alt.n+'，'+right+' 通过 '+alt.b+'/'+alt.n+'。')
  }
  sentences.push('两组开发用时中位数依次为 '+times[0]+' 秒和 '+times[1]+' 秒。')
  $('verdict').textContent=sentences.join('')
  active=active||k.gain[0]||k.lost[0]||k.neither[0]||d.tasks[0].task
  const cell=(t,id)=>d.records.find(x=>x.task===t.task&&x.profile===id)
  const result=x=>clean&&x.diagnostic?x.diagnostic:x
  const side=x=>{
   const v=result(x).delivered
   return '<span class="status '+(v===null?'missing':v?'passed':'failed')+'">'+mark(v)+(x.diagnostic?' *':'')+'<small>'+Math.round(x.seconds)+' 秒</small></span>'
  }
  $('list').innerHTML='<div class="row head"><span class="code">编号</span><span>业务任务</span><span>'+esc(left)+'</span><span>'+esc(right)+'</span><span></span></div>'+d.tasks.map(t=>'<button data-id="'+t.task+'" class="row '+(t.task===active?'active':'')+'" aria-expanded="'+(t.task===active)+'" aria-controls="detail"><span class="code">'+t.code+'</span><span>'+esc(t.title)+'</span>'+side(cell(t,p.left))+side(cell(t,p.right))+'<span>›</span></button>').join('')
  for(const row of document.querySelectorAll('[data-id]'))row.onclick=()=>{
   active=row.dataset.id;draw()
   document.querySelector('[data-id="'+active+'"]').focus({preventScroll:true})
   $('detail').scrollIntoView({block:'nearest'})
  }
  const t=d.tasks.find(x=>x.task===active)
  const desc=x=>'<div><b>'+esc(d.profiles[x.profile])+'　'+mark(result(x).delivered)+'</b><p>'+esc(result(x).why)+'</p><small>'+(!x.diagnostic?'':clean?'另验已排除该份的构建产物。':'另验后'+mark(x.diagnostic.delivered)+'。')+'匿名号 '+esc(x.id)+'</small></div>'
  $('detail').innerHTML='<div class="between"><h3>'+esc(t.code+' · 候选 L'+t.code.slice(-1)+'　'+t.question)+'</h3><a target="_blank" rel="noopener" href="'+esc(t.link)+'">原工单 ↗</a></div><p><b>原项目复现　</b>'+esc(t.example)+'</p><p class="small">'+esc(t.limit)+'</p><div class="detail">'+desc(cell(t,p.left))+desc(cell(t,p.right))+'</div>'
  $('note').textContent='* 原规则把交付目录中的额外构建产物算作返工。另验仅排除已识别的缓存、测试二进制和日志，再执行相同的代码验收。两种口径分别展示。'
  $('source').textContent=d.records.filter(x=>x.observed==='未回传').length+' 份未回传实际型号。'
 }
 draw()
}
