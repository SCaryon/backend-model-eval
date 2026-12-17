let player=0,selectedOrder=0,replayMS=0,limitMS=60000,slow=0,quick=0
function pauseReplay(){
 if(player)cancelAnimationFrame(player)
 player=0
 $('play').textContent='播放'
}
const atTime=(p,t)=>p.at!==null&&p.at>=0&&p.at<=t
function renderReplay(){
 selectedOrder=0
 const readyTimes=pair.map(recover).filter(x=>x!=null)
 slow=Math.max(1,...readyTimes)
 quick=readyTimes.length?Math.min(...readyTimes):0
 const valid=pair.every(m=>m.arrivals?.length===120)
 if(!valid){
  show('boards',empty('回执证据不完整，无法回放。'))
  show('arrivalChart','')
  show('order','')
  return
 }
 const boards=pair.map((m,i)=>{
  const shops=Array.from({length:12},(_,s)=>{
   const merchant='M'+String(s+1).padStart(2,'0')
   const buttons=m.arrivals.slice(s*10,s*10+10).map((order,j)=>
    '<button class="order" data-n="'+(s*10+j)+'" id="order-'+i+'-'+(s*10+j)+'" title="'+esc(order.label+' · '+sec(order.at,3))+'" aria-label="'+esc(fullName(m)+' '+merchant+' '+order.label)+'">'+(j+1)+'</button>').join('')
   return '<div class="shop"><strong>'+merchant+'</strong>'+buttons+'</div>'
  }).join('')
  return '<div class="board"><h3>'+side(i)+esc(fullName(m))+'</h3><div class="info"><strong class="count" id="count'+i+'"></strong><p>收齐 '+sec(recover(m),3)+'<br>暂停调用 '+nice(calls(m))+' 次</p></div>'+shops+'</div>'
 })
 show('boards',boards.join(''))
 selectOrder(0)
 setExtent(slow)
 updateTime(0)
}
function renderArrivals(){
 const timeX=t=>1000*Math.min(1,t/limitMS)
 const paths=pair.map((m,i)=>{
  const points=m.arrivals.map(x=>x.at).filter(x=>x!=null&&x>=0&&x<=limitMS).sort((a,b)=>a-b)
  const d='M0 128'+points.map((ms,n)=>' H'+timeX(ms).toFixed(3)+' V'+(128-n-1)).join('')+' H1000'
  return '<path d="'+d+'" fill="none" class="stepCurve series'+i+'" vector-effect="non-scaling-stroke"/>'
 })
 const marks=pair.map((m,i)=>'<div>'+side(i)+'<strong>'+esc(short(m)+' '+effort[m.effort])+'</strong><span>50%　'+sec(m.recovery?.p50MS,3)+'</span><span>95%　'+sec(m.recovery?.p95MS,3)+'</span></div>').join('')
 show('arrivalChart','<div class="curvekeys">'+marks+'</div><div class="curveArea"><div class="curvelabels"><span>120</span><span>60</span><span>0</span></div>'+
 '<svg id="arrivalPlot" viewBox="0 0 1000 136" preserveAspectRatio="none" role="img" aria-label="累计收单数随时间的变化，点击任一时刻或使用下方滑块定位">'+
 '<path d="M0 8H1000M0 68H1000M0 128H1000M250 8V128M500 8V128M750 8V128" stroke="#cbdad9" stroke-dasharray="3 4" fill="none" vector-effect="non-scaling-stroke"/>'+
 paths.join('')+'<path id="playhead" d="M0 1V135" stroke="#1c343a" stroke-width="2" vector-effect="non-scaling-stroke"/></svg></div>')
 $('arrivalPlot').onclick=e=>{
  pauseReplay()
  const area=$('arrivalPlot').getBoundingClientRect()
  updateTime(Math.max(0,Math.min(1,(e.clientX-area.left)/area.width))*limitMS)
 }
}
function setExtent(ms){
 limitMS=ms
 $('slider').max=String(ms)
 $('extent').textContent=sec(ms,3)
 renderArrivals()
}
function selectOrder(index){
 selectedOrder=index
 const reference=pair[0].arrivals[index]
 const item=m=>m.arrivals[index]
 const keys=[['金额',m=>item(m).cents+' 分'],['订单号',m=>'<code>'+esc(item(m).order||'—')+'</code>'],
  ['钱包实际扣款',m=>item(m).wallet+' 次'],['商家实际收单',m=>item(m).notices+' 次'],
  ['通知入账时间',m=>sec(item(m).at,3)],['流水序号',m=>nice(item(m).sequence)],
  ['最终核对',m=>item(m).verified?label('pass','一致'):label('fail','不一致')],
  ['原始证据',m=>'<a href="'+checkPath(m,'R03')+'orders.json">订单</a>　<a href="'+checkPath(m,'R03')+'deadline.json">截止快照</a>　<a href="'+checkPath(m,'R03')+'evidence.json">全程流水</a>']]
 show('order',head(reference.label+'　·　商家 '+reference.shop,'以下展示完整观察期的核对结果。上方格子随回放时刻变化。')+compareRows(keys,''))
 document.querySelectorAll('.order').forEach(b=>{const match=+b.dataset.n===selectedOrder;b.classList.toggle('selected',match);b.setAttribute('aria-pressed',String(match))})
}
function updateTime(t){
 replayMS=Math.min(limitMS,Math.max(0,t))
 $('time').textContent=(replayMS/1000).toFixed(3)+' s'
 $('slider').value=String(replayMS)
 $('playhead')?.setAttribute('transform','translate('+(replayMS/limitMS*1000).toFixed(2)+' 0)')
 pair.forEach((m,i)=>{
  let n=0
  m.arrivals.forEach((p,j)=>{
   const button=$('order-'+i+'-'+j)
   const ok=atTime(p,replayMS)
   button.classList.toggle('received',ok)
   button.classList.toggle('missing',!ok&&replayMS>=60000)
   if(ok)n++
  })
  $('count'+i).textContent=n+' / 120'
 })
}
function setupReplay(){
 $('boards').onclick=e=>{if(e.target.dataset.n!=null)selectOrder(Number(e.target.dataset.n))}
 $('slider').oninput=e=>{pauseReplay();updateTime(+e.target.value)}
 $('start').onclick=()=>{pauseReplay();setExtent(slow);updateTime(0)}
 $('oneSecond').onclick=()=>{pauseReplay();setExtent(Math.max(1000,slow));updateTime(1000)}
 $('jump').onclick=()=>{pauseReplay();setExtent(slow);updateTime(quick)}
 $('end').onclick=()=>{pauseReplay();setExtent(slow);updateTime(slow)}
 $('deadline').onclick=()=>{pauseReplay();setExtent(60000);updateTime(60000)}
 $('play').onclick=()=>{
  if(player){pauseReplay();return}
  if(replayMS>=slow){setExtent(slow);updateTime(0)}
  const start=performance.now(),initial=replayMS
  $('play').textContent='暂停'
  const tick=time=>{
   updateTime(Math.min(limitMS,initial+(time-start)*limitMS/8000))
   if(replayMS>=limitMS)pauseReplay()
   else player=requestAnimationFrame(tick)
  }
  player=requestAnimationFrame(tick)
 }
}
