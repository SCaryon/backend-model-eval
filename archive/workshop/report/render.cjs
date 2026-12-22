// Maintainer-only print step, always offline. The shipped HTML is self contained.
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {resolve,join}=require('node:path')
const {pathToFileURL}=require('node:url')
const root='reports/workshop-160',screens='.local/workshop-screens'
fs.mkdirSync(screens,{recursive:true})
;(async()=>{
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args:['--disable-background-networking','--disable-component-update','--no-first-run']})
 try{
 const ctx=await b.newContext({offline:true,acceptDownloads:true,locale:'zh-CN',viewport:{width:1400,height:980}})
 const p=await ctx.newPage(),errors=[]
 p.setDefaultTimeout(10000)
 p.on('pageerror',e=>errors.push(e.message))
 p.on('request',r=>{if(!/^(file|blob|data):/.test(r.url()))errors.push(r.url())})
 p.on('console',e=>{if(e.type()==='error')errors.push(e.text())})
 await p.goto(pathToFileURL(resolve(root,'index.html')).href)
 await p.evaluate(()=>document.fonts.ready)
 const image=(name,fullPage=false)=>p.screenshot({path:join(screens,name+'.png'),fullPage})
 const click=sel=>p.locator(sel).first().click()

 const width=async()=>{
  const m=await p.evaluate(()=>({view:innerWidth,body:document.body.scrollWidth,w:document.documentElement.scrollWidth,
   bad:[...document.querySelectorAll('.tools,.switch,.duel,.box,.scene,.mini,.compare,.sourcebar,.three,.record-top,.tag,.variant,.flow,.picks,.figures,.download,nav')].filter(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+2).map(el=>el.className)}))
  assert(m.view>=Math.max(m.body,m.w)-1&&!m.bad.length,JSON.stringify(m))
 }
 await image('desktop');await image('all',true);await width()
 await click('[data-follow]')
 assert.equal(await p.locator('#followup tbody tr').count(),12)
 await click('[data-view="home"]')
 await click('[data-follow="restore"]')
 assert.equal(await p.locator('.relay-tiers tbody tr').count(),19)
 assert.equal(await p.locator('.relay-pairs tbody tr').count(),6)
 await click('[data-view="home"]')
 const init=await p.evaluate(()=>{
  const {d,st}=JSON.parse(document.getElementById('payload').textContent)
  return {n:d.rows.length,work:d.work.map(w=>({task:w.task,n:w.total.n,expand:w.gate.expand})),pairs:st.pairs.length}
 })
 assert.equal(init.pairs,6)
 for(const k of ['lines','tests','output','seconds']){
  const sel='[data-cost="'+k+'"]';await click(sel)
  assert.equal(await p.getAttribute(sel,'aria-pressed'),'true');await width()
 }
 await click('[data-view="work"]')
 const audit=await p.evaluate(()=>{
  const get=id=>document.getElementById(id)
  const btn=s=>{const e=document.querySelector(s);if(!e)throw Error(s);e.click()}
  const set=(id,x)=>{const el=get(id);el.value=x;el.dispatchEvent(new Event('change',{bubbles:true}))}
  const list=s=>[...document.querySelectorAll(s)]
  const must=(x,msg)=>{if(!x)throw Error(msg)}
  const {d,files}=JSON.parse(get('payload').textContent)
  let rows=0,anchors=0,paths=0,scenes=0,tests=0,revised=0
  for(const w of d.work){
   btn('#tasks [data-order="'+w.task+'"]')
   must(get('scene').textContent.includes(w.scene.key),'scene')
   btn('#scene summary')
   must(get('scene').querySelector('pre').textContent.includes('"starter"'),'sample')
   must(get('scene').querySelector('pre').textContent.includes('"reference"'),'reference')
   scenes++
   for(const scope of w.gate.expand?['pilot','expansion','all']:['all']){
    set('scope',scope)
    const count=scope==='all'?w.total.n:scope==='pilot'?12:45
    must(list('#tiers .trial').length===count,'tiers')
    must(list('#matrix tbody tr').length===count,'probes')
    must(list('#matrix .cell').length===count*8,'cells')
   }
   for(const [key,total] of Object.entries({failed:w.total.n-w.total.ready,ready:w.total.ready,partial:w.total.valid-w.total.all,invalid:w.total.n-w.total.valid,all:w.total.n})){
    set('filter',key)
    must(list('#matrix tbody tr').length===total,'filter '+key)
   }
   for(const r of d.rows.filter(v=>v.task===w.task)){
    const id=r.id
    btn('#tiers .trial[data-record="'+id+'"]')
    must(get('record').open&&get('record-id').innerText===id,id)
    must(list('#record-body tbody tr').length===10,'number of groups')
    btn('[data-sub="meta"]')
    must(get('record-body').textContent.includes(r.digest),'digest')
    btn('[data-sub="tests"]')
    must(list('.variant').length===r.variants.length,'test count')
    for(const v of r.variants){
     tests++
     if(!v.line)continue
     btn('#test-'+v.variant+' [data-jump]')
     const [path,n]=v.line.split(':')
     const el=get('record-body').querySelector('.highlight')
     must(el&&el.dataset.line===n&&get('file').selectedOptions[0].text===path,id+' '+v.line)
     const src=files[id].find(f=>f.path===path).rows.find(y=>y[1]===Number(n))[2]
     must(el.querySelector('code').textContent===src,'line content')
     anchors++;btn('[data-sub="tests"]')
    }
    if(w.task!=='receipt'){
     btn('[data-sub="after"]')
     must(list('.after-table tbody tr').length===8,'revision '+id)
     const review=(w.task==='restore'?d.recovery.items:d.review.rows).find(x=>x.original===id)
     if(review.examples?.length){
      const detail=get('record-body').querySelector('details')
      must(detail.querySelector('summary').textContent.includes('三轮复现'),'repeated check')
      const fact=JSON.parse(detail.querySelector('pre').textContent)
      must(fact.actual.ID===fact.expected.ID&&fact.expected.Error==='cursor'&&!fact.actual.Error,'replayed cursor difference')
     }
     if(review.cause==='legacy'){
      btn('[data-jump="shift_handover_test.go:686"]')
      const el=get('record-body').querySelector('.highlight')
      must(el?.dataset.line==='686'&&el.textContent.includes('bad atelier/1'),'legacy assertion')
      btn('[data-sub="after"]')
     }
     for(const z of review.rows.filter(x=>x.line)){
      const loc=z.line
      const [path,n]=loc.split(':')
      btn('.after-table [data-jump="'+loc+'"]')
      const el=get('record-body').querySelector('.highlight')
      must(el&&el.dataset.line===n&&get('file').selectedOptions[0].text===path,'revision '+id+' '+loc)
      const src=files[id].find(f=>f.path===path).rows.find(y=>y[1]===Number(n))[2]
      must(el.querySelector('code').textContent===src,'revision line')
      revised++;btn('[data-sub="after"]')
     }
    }else must(document.querySelector('[data-sub="after"]').hidden,'no follow-up')
    btn('[data-sub="code"]')
    btn('[data-code="diff"]')
    for(const [i,f] of files[id].entries()){
     set('file',String(i))
     must(list('.code .ins').length===f.add&&list('.code .del').length===f.del,'diff '+f.path)
     btn('[data-code="final"]')
     must(list('.code .line').length===f.rows.filter(a=>a[1]).length,'lines '+f.path)
     btn('[data-code="diff"]');paths++
    }
    rows++;btn('#dismiss')
    if(r.variants.length){
     const k=r.variants[0].variant
     btn('#matrix [data-record="'+id+'"][data-key="'+k+'"]')
     must(get('test-'+k).classList.contains('focus'),'highlight')
     btn('#dismiss')
    }
   }
  }
  return {rows,anchors,paths,scenes,tests,revised}
 })
 assert.equal(audit.rows,init.n)
 await p.evaluate(()=>scrollTo(0,0))
 await image('detail',true)
 await click('[data-view="method"]')
 const keys=await p.locator('[data-save]').evaluateAll(xs=>xs.map(x=>x.dataset.save))
 assert.equal(keys.length,8)
 for(const name of keys){
  const [download]=await Promise.all([p.waitForEvent('download'),click('[data-save="'+name+'"]')])
  assert.equal(download.suggestedFilename(),name)
  assert.deepEqual(fs.readFileSync(await download.path()),fs.readFileSync(join(root,name)))
  await download.delete()
 }
 const widths=[320,360,375,390,412,540,768,820,1024,1440]
 for(const w of widths){
  await p.setViewportSize({width:w,height:w<=540?863:980})
  await width()
  await click('[data-view="home"]');await width()
  if(w===390)await image('mobile')
  await click('[data-view="work"]')
  for(const x of init.work){
   await click('#tasks [data-order="'+x.task+'"]')
   await width()
  }
  if(w===390)await image('mobile-task')
  await click('#matrix .cell')
  await width()
  await click('[data-sub="result"]');await width()
  await click('[data-sub="code"]');await width()
  if(w===390)await image('mobile-code')
  await p.keyboard.press('Escape')
  assert(!await p.locator('dialog').isVisible())
  await click('[data-view="method"]')
 }
 console.log('Offline UI',audit,keys.length,'CSV downloads,',widths.length,'widths')
 await p.setViewportSize({width:1400,height:1000})
 await p.emulateMedia({media:'print'})
 await p.evaluate(()=>document.fonts.ready)
 const layout=await p.evaluate(()=>[...document.querySelectorAll('.page')].map((pg,i)=>{
  const body=pg.querySelector('.bodycopy'),foot=pg.querySelector('.foot'),b=e=>e.getBoundingClientRect()
  return {page:i+1,free:Math.round(b(foot).top-b(body.lastElementChild).bottom),
   extra:Math.round(b(foot).bottom+parseFloat(getComputedStyle(pg).paddingBottom)-b(pg).bottom),
   wide:Math.max(body.scrollWidth-body.clientWidth,...[...body.querySelectorAll('table,code')].map(x=>Math.round(b(x).right-b(body).right)))}
 }))
 console.table(layout)
 const bad=layout.filter(g=>g.extra>1||g.wide>1||g.free<7)
 const file=bad.length?join(screens,'preview.pdf'):join(root,'benchmark.pdf')
 await p.pdf({path:file,printBackground:true,preferCSSPageSize:true,tagged:true,outline:true})
 assert.equal(layout.length,12+2*init.work.filter(w=>w.expand).length)
 assert.deepEqual(errors,[])
 assert.deepEqual(bad,[],'print content overflow')
 console.log('Verified',file,fs.statSync(file).size)
 }finally{await b.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
