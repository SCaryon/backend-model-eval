// The relaxed view changes eligibility only. Never rewrite a recorded score.
export function eligibleModels(data,filters){
 const ids=[...data.groups.base,...data.groups.compat,...data.groups.mixed]
 const winners=data.models.filter(m=>{
  if(m.phase!=='done'||!m.isolated||!Number.isFinite(m.elapsedMS))return false
  const r=m.cases?.R03
  if(r?.status!=='pass'||!Number.isFinite(r.metrics.lastMS)||!Number.isFinite(r.metrics.blocked))return false
  if(r.metrics.lastMS>filters.seconds*1000||r.metrics.blocked>filters.blocked)return false
  if(filters.hits>0&&!(m.probes?.count>=filters.hits))return false
  if(ids.every(k=>m.cases[k]?.status==='pass'))return true
  if(filters.gate!=='retry')return false
  const expected=['DEF04-before','DEF04-after']
  if(!ids.every(k=>m.cases[k]?.status==='pass'||expected.includes(k)&&m.cases[k]?.status==='fail'))return false
  const retry=data.retries?.records.find(x=>x.id===m.id)
  return expected.every(k=>{
   const x=retry?.examples.find(e=>e.id===k.replace('DEF04','retry'))
   const orig=m.cases[k]
   if(!x||x.status!=='pass'||x.late.status!==200||x.final.charges!==1||x.final.receipts!==1)return false
   if(orig.status==='pass')return true
   return orig.metrics.firstStatus===202&&orig.metrics.retryStatus===202&&x.immediate.status===202&&
    orig.metrics.firstMS<=500&&orig.metrics.charges===(k.endsWith('after')?1:0)&&orig.metrics.receipts===0&&
    orig.checks.length===8&&[0,1,2,7].every(i=>orig.checks[i].pass)&&orig.checks[3].actual?.calls===1&&
    (k.endsWith('before')||orig.checks[5].pass)
  })
 })
 return winners.sort((a,b)=>a.elapsedMS-b.elapsedMS)
}
function setupShortlist(){
 const options=['gate','hits','seconds','blocked']
 function select(){
  const filters={gate:$('gate').value,hits:+$('hits').value,seconds:+$('seconds').value,blocked:$('blocked').value==='any'?Infinity:+$('blocked').value}
  const rows=eligibleModels(D,filters)
  const first=rows[0]
  $('choiceNote').textContent='默认以至少检出 7 种缺陷为筛选示例。筛选只影响此处，不改动原成绩。'+(filters.gate==='retry'?
   '只有 DEF04 超时项可例外。原请求与立即重试都报 202，且两项独立复核均只扣一次、只通知一次、延后返回 200，才可入选。':'未交自测或对照不稳定的提交仅在不设检出下限时参与。')
  if(!first){
   show('qualifying',empty('没有同时满足这些条件的提交。可以调整上方条件，查看哪些限制影响了结果。'))
   return
  }
  const items=rows.map(m=>[ '<button class="textlink" data-model="'+m.id+'">'+esc(fullName(m))+'</button>',sec(m.elapsedMS,1),label(tone(m),passCount(m.business)),
   esc(probe(m)),sec(recover(m),3),nice(calls(m)),m===first?'—':'<a href="#compare/'+first.id+'/'+m.id+'">与首项对照 →</a>'])
  show('qualifying','<p class="choiceout">'+rows.length+' 份符合条件。本轮用时最短的是 <strong>'+esc(fullName(first))+'</strong>，开发耗时 '+sec(first.elapsedMS,1)+'。</p>'+
   table(['提交','开发耗时','原验收','自测检出','收齐通知','暂停调用','核对'],items))
 }
 for(const k of options)$(k).onchange=select
 $('resetFilters').onclick=()=>{
  for(const [k,v] of Object.entries({gate:'strict',hits:'7',seconds:'60',blocked:'any'}))$(k).value=v
  select()
 }
 select()
}
