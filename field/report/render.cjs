// Local Chromium only. No account, online fonts, fetches or external services.
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright')
const assert=require('node:assert/strict')
const {resolve}=require('node:path')
const {pathToFileURL}=require('node:url')
const fs=require('node:fs')
const phase=process.argv[2]
assert(['pilot','final'].includes(phase))
const final=phase==='final'
const folder=final?'reports/field-130':'.local/field-pilot'
const base='tmp/pdfs/field-'+phase
const dst=final?'output/pdf/后端模型评测-v1.3.0.pdf':base+'/draft.pdf'
const data=JSON.parse(fs.readFileSync(folder+'/summary.json'))
assert.equal(data.meta.phase,final?'all':'pilot')
const html=pathToFileURL(resolve(folder,'index.html')).href
fs.mkdirSync(base,{recursive:true})
fs.mkdirSync('output/pdf',{recursive:true})
;(async()=>{
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args:['--disable-background-networking','--disable-component-update','--no-first-run']})
 try{
  const p=await b.newPage({offline:true,locale:'zh-CN',viewport:{width:1440,height:1060}})
  const errors=[]
  p.setDefaultTimeout(4500)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('request',r=>{if(!r.url().startsWith('file:')&&!r.url().startsWith('data:'))errors.push(r.url())})
  await p.goto(html)
  await p.evaluate(()=>document.fonts.ready)
  assert.deepEqual(errors,[])
  const columns=async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  const screen=async s=>{
   await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
   await p.screenshot({path:base+'/'+s+'.png'})
  }
  await columns()
  await screen('desktop')
  assert.equal(await p.locator('#profiles tbody tr').count(),data.matrix.length)
  for(const name of new Set(data.matrix.map(x=>x.name))){
   await p.selectOption('#family',name)
   assert.equal(await p.locator('#profiles tbody tr').count(),data.matrix.filter(x=>x.name===name).length)
  }
  await p.click('#clear')
  await p.selectOption('#criterion','full')
  assert.equal(await p.locator('#profiles tbody button[data-profile]').count(),data.stable.length)
  await p.click('#clear')
  await p.selectOption('#sort','time')
  assert.equal(await p.locator('#profiles [data-profile]').first().getAttribute('data-profile'),
   data.matrix.toSorted((a,b)=>a.all.time.median-b.all.time.median)[0].id)
  await p.click('#clear')
  if(final){
   assert.equal(await p.locator('#changes tbody tr').count(),15)
   await p.locator('#changes tbody a').first().click()
   await p.waitForSelector('#curves svg')
   assert.equal(await p.inputValue('#pickA'),data.matrix[0].id)
   assert.equal(await p.inputValue('#pickB'),data.matrix[1].id)
   await p.click('nav a[href="#matrix"]')
   await p.waitForSelector('#profiles')
  }
  // Exercise the same DOM event handlers that users trigger, for each saved implementation.
  const checked=await p.evaluate(()=>{
   const runs=[...document.querySelectorAll('#profiles [data-run]')]
   let versions=0,locations=0
   for(const button of runs){
    button.click()
    if(!document.getElementById('drawer').open)throw Error('drawer did not open')
    const pick=document.getElementById('pickFile')
    if(pick)for(let i=0;i<pick.options.length;i++){
     pick.selectedIndex=i;pick.dispatchEvent(new Event('change'))
     if(!document.getElementById('program').textContent)throw Error('no source')
     versions++
    }
    for(const btn of document.querySelectorAll('#detail [data-line]')){
     btn.click()
     const [path]=btn.dataset.line.split(':')
     const mark=document.querySelector('#program mark')
     if(!pick.value.endsWith('/'+path)||!mark?.textContent.trim())throw Error('broken source link '+btn.dataset.line)
     locations++
    }
    document.getElementById('close').click()
   }
   return {drawers:runs.length,versions,locations}
  })
  assert.equal(checked.drawers,data.total.n)
  assert.equal(checked.versions,data.rows.reduce((n,r)=>n+r.changed.detail.length,0))
  assert.equal(checked.locations,data.diagnostic?.groups.reduce((n,g)=>n+g.caught,0)||0)
  await p.locator('#profiles button[data-profile]').first().click()
  await screen('detail')
  await p.keyboard.press('Escape')
  await p.click('nav a[href="#compare"]')
  await p.waitForSelector('#curves svg')
  for(const j of ['0','1','2'])for(const i of ['1','2','3','4','5']){
   await p.selectOption('#scenario',j)
   await p.selectOption('#rep',i)
   await p.locator('#cursor').evaluate(e=>{e.value=e.max;e.dispatchEvent(new Event('input'))})
   assert.equal(await p.locator('#readout .read').count(),2)
   await p.click('#sla')
   assert.equal(await p.locator('#clock').textContent(),'800 ms')
  }
  const a=await p.inputValue('#pickA')
  await p.click('#swap')
  assert.equal(await p.inputValue('#pickB'),a)
  await p.selectOption('#rep','1')
  await screen('compare')
  for(const [scenario,stores] of [['0',[]],['1',['m0']],['2',['m4','m9']]]){
   await p.selectOption('#scenario',scenario)
   assert.equal(await p.locator('#merchant').isDisabled(),stores.length===0)
   assert.equal(await p.locator('#merchant option').count(),stores.length+1)
   for(const merchant of stores){
    await p.selectOption('#merchant',merchant)
    assert((await p.textContent('#plotTitle')).includes(merchant))
    assert.equal(await p.textContent('#clock'),'300 ms')
    if(merchant==='m9')await screen('recovery')
    await p.locator('#cursor').evaluate(e=>{e.value=0;e.dispatchEvent(new Event('input'))})
    assert((await p.locator('#readout .read').allTextContents()).every(s=>s.includes('0.0%')&&!s.includes('100.0%')))
    await p.click('#sla')
    assert.equal(await p.textContent('#clock'),'1000 ms')
    assert((await p.locator('#readout .read').allTextContents()).every(s=>s.includes('剩余 0 条')))
   }
  }
  await p.selectOption('#merchant','')
  assert.equal(await p.textContent('#clock'),'800 ms')
  await p.click('nav a[href="#sessions"]')
  assert.equal(await p.locator('#runs tbody tr[data-run]').count(),data.rows.length)
  await p.selectOption('#filterResult','miss')
  assert.equal(await p.locator('#runs tbody tr[data-run]').count(),data.rows.filter(r=>!r.complete).length)
  await p.click('#resetSessions')
  const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#saveDetail')])
  assert.deepEqual(fs.readFileSync(await dl.path()),fs.readFileSync(folder+'/attempts.csv'))
  await p.click('nav a[href="#method"]')
  await p.waitForSelector('#method .block')
  if(data.diagnostic){
   await p.click('nav a[href="#review"]')
   await p.waitForSelector('#review .block')
   assert.equal(await p.locator('#review .tableBox:not(#checksTable) tbody tr').count(),data.matrix.length+8)
   await screen('diagnostic')
   if(final){
    for(const [i,path,part] of [[0,'relay/isolation_test.go','Delivered: 2'],[1,'works/filter_test.go','base+all']]){
     await p.click('#readExample'+i)
     assert.equal(await p.inputValue('#pickFile'),path)
     assert((await p.locator('#program mark').textContent()).includes(part))
     await p.click('#close')
    }
   }
   await p.click('#resetReview')
   assert.equal(await p.locator('[data-review]').count(),data.rows.length*4)
   for(const g of data.diagnostic.groups){
    await p.selectOption('#whichVariant',g.variant)
    assert.equal(await p.locator('[data-review]').count(),data.per[g.task].n)
    await p.selectOption('#whichDecision','caught')
    assert.equal(await p.locator('[data-review]').count(),g.caught)
    await p.selectOption('#whichDecision','')
   }
   await p.click('#resetReview')
   await p.selectOption('#whichDecision','review')
   const sample=data.diagnostic.unresolved.find(v=>v.state==='review')
   if(sample){
    await p.selectOption('#whichProfile',data.rows.find(r=>r.id===sample.id).profile)
    await p.locator('[data-review="'+sample.id+'"]').first().click()
    assert(await p.locator('#drawer').isVisible())
    assert((await p.locator('#detail').innerText()).includes(sample.name))
    await p.click('#close')
   }
   const [tests]=await Promise.all([p.waitForEvent('download'),p.click('#saveTests')])
   assert.deepEqual(fs.readFileSync(await tests.path()),fs.readFileSync(folder+'/tests.csv'))
  }
  await p.goto('about:blank')
  await p.setViewportSize({width:390,height:844})
  await p.goto(html)
  await p.evaluate(()=>document.fonts.ready)
  await p.evaluate(()=>scrollTo(0,0))
  await columns()
  assert.equal(await p.locator('header').count(),1)
  await screen('mobile')
  await p.locator('#profiles button[data-profile]').first().click()
  await columns()
  await p.click('#close')
  for(const id of ['compare','method','sessions',...(data.diagnostic?['review']:[]),'matrix']){
   await p.click('nav a[href="#'+id+'"]')
   await p.waitForSelector('#'+id)
   await columns()
   if(id==='compare')await screen('compare-mobile')
  }
  for(const width of [360,768,1024]){
   await p.setViewportSize({width,height:860})
   await columns()
  }
  await p.setViewportSize({width:1440,height:1060})
  await p.emulateMedia({media:'print'})
  await p.evaluate(()=>document.fonts.ready)
  const pages=await p.evaluate(()=>[...document.querySelectorAll('.page')].map((s,i)=>{
   const area=s.querySelector('.pc').getBoundingClientRect()
   const end=s.querySelector('.folio').getBoundingClientRect()
   const spill=[...s.querySelectorAll('th,td,.pc>*')].filter(e=>e.getBoundingClientRect().right>area.right+2||e.getBoundingClientRect().left<area.left-2)
   return {page:i+1,bottom:Math.floor(end.top-area.bottom),spill:spill.length,examples:spill.slice(0,2).map(e=>e.innerText.slice(0,25))}
  }))
  console.log('print metrics',pages,checked)
  assert(pages.length===(data.diagnostic?9:8)&&pages.every(s=>s.bottom>=6&&s.spill===0),'check page dimensions')
  assert.deepEqual(errors,[])
  await p.pdf({path:dst,preferCSSPageSize:true,printBackground:true,tagged:true,outline:true})
  console.log('verified desktop and mobile, PDF',dst,fs.statSync(dst).size)
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
