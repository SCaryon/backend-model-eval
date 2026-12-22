// Maintainer print step. Reads only the generated local file in an offline browser context.
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {resolve,join}=require('node:path')
const {pathToFileURL}=require('node:url')
const mode=process.argv[2]
assert(['pilot','final'].includes(mode))
const out=mode==='pilot'?'.local/repair-140-preview':'reports/repair-140'
const shots='.local/repair-140-shots-'+mode
fs.mkdirSync(shots,{recursive:true})
const file=pathToFileURL(resolve(out,'index.html')).href
;(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args:['--disable-background-networking','--disable-component-update','--no-first-run']})
 try{
  const p=await browser.newPage({offline:true,locale:'zh-CN',reducedMotion:'reduce',acceptDownloads:true,viewport:{width:1440,height:1050}})
  p.setDefaultTimeout(8000)
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,200))})
  p.on('request',r=>{if(!/^(file:|data:|blob:)/.test(r.url()))errors.push(r.url())})
  const screen=async(name,fullPage=false)=>p.screenshot({path:join(shots,name+'.png'),fullPage})
  const columns=async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'unintended horizontal scrolling')
  await p.goto(file)
  await p.evaluate(()=>document.fonts.ready)
  assert.deepEqual(errors,[])
  const expected=await p.evaluate(()=>{
   const {d}=JSON.parse(document.getElementById('payload').textContent)
   return {mode:d.phase,n:d.rows.length,tests:d.total.caught,files:d.rows.reduce((n,r)=>n+r.files.length,0),parts:Object.values(d.byTask).map(t=>[t.task,t.profiles])}
  })
  assert.equal(expected.mode,mode)
  await columns()
  await screen('desktop')
  await screen('all',true)
  for(const [task,n] of expected.parts){
   await p.locator('[data-task="'+task+'"]').click()
   assert.equal(await p.locator('[data-step]').count(),5)
   for(let i=0;i<5;i++){
    const b=p.locator('[data-step]').nth(i)
    await b.click()
    assert.equal(await b.getAttribute('aria-pressed'),'true')
    assert.equal(await p.locator('.compare-steps b').count(),2)
    assert((await p.innerText('#observation')).includes((await b.innerText()).replace(/^\d+\s*/,'')))
   }
   await p.locator('[data-example]').click()
   assert.equal(await p.locator('.line.target').count(),1)
   await p.keyboard.press('Escape')
   assert.equal(await p.locator('#ranking tr').count(),n)
   assert.equal(await p.locator('#ranking [data-id]').count(),n*3)
   await p.selectOption('#family',{index:1})
   assert(await p.locator('#ranking tr').count()<n)
   await p.selectOption('#family',{index:0})
   await p.selectOption('#order','time')
   const times=await p.locator('#ranking .num').evaluateAll(els=>els.map(x=>Number(x.innerText)))
   assert.deepEqual(times,[...times].sort((a,b)=>a-b))
   await p.selectOption('#order','profile')
   await p.selectOption('#right',{index:n-1})
   assert.equal(await p.locator('#duel .duel').count(),2)
   assert.equal(await p.locator('#variations .variation').count(),4)
   await p.locator('#ranking [data-id]').first().click()
   assert(await p.isVisible('#record'))
   await p.locator('[data-rep]').nth(1).click()
   assert((await p.innerText('#recordName')).includes('第 2 次'))
   await p.locator('[data-view="quality"]').click()
   await p.locator('[data-view="source"]').click()
   await p.keyboard.press('Escape')
   assert(!await p.isVisible('#record'))
   await p.locator('#quality').scrollIntoViewIfNeeded()
   await screen(task+'-quality')
  }
  const measured=await p.evaluate(()=>{
   const {d,diffs}=JSON.parse(document.getElementById('payload').textContent)
   const el=k=>document.getElementById(k)
   let samples=0,tests=0,files=0
   for(const part of Object.values(d.byTask)){
    document.querySelector('[data-task="'+part.task+'"]').click()
    for(const b of el('ranking').querySelectorAll('[data-id]')){
     const r=d.rows.find(x=>x.id===b.dataset.id)
     b.click()
     if(!el('record').open||!el('recordKind').textContent.includes(r.id)||!el('readout').textContent.includes(r.digest))throw Error('wrong entry '+r.id)
     if(el('readout').querySelectorAll('tbody tr').length!==r.groups.length)throw Error('missing groups')
     document.querySelector('[data-view="quality"]').click()
     if(el('readout').querySelectorAll('.probe').length!==r.variants.length)throw Error('wrong quality')
     for(const v of r.variants.filter(v=>v.line)){
      const anchor=el('readout').querySelector('[data-line="'+v.line+'"]')
      if(!anchor)throw Error('missing test '+r.id+' '+v.line)
      anchor.click()
      const target=el('readout').querySelector('.line.target')
      if(!target||el('file').value+':'+target.querySelector('i:nth-child(2)').textContent!==v.line)throw Error('bad jump '+v.line)
      const file=diffs[r.id].find(f=>f.path===el('file').value)
      const expected=file.rows.find(([i,j])=>j===Number(v.line.split(':')[1]))[2]
      if(expected!==target.querySelector('span').textContent)throw Error('bad source')
      tests++
      document.querySelector('[data-view="quality"]').click()
     }
     document.querySelector('[data-view="source"]').click()
     for(const file of diffs[r.id]){
      el('file').value=file.path
      el('file').dispatchEvent(new Event('change'))
      const box=el('readout')
      if(box.querySelectorAll('.line').length!==file.rows.length||
       box.querySelectorAll('.plus').length!==file.add||box.querySelectorAll('.minus').length!==file.del)throw Error('bad diff '+r.id)
      files++
     }
     samples++
     el('dismiss').click()
    }
   }
   return {samples,tests,files}
  })
  assert.deepEqual(measured,{samples:expected.n,tests:expected.tests,files:expected.files})
  for(const file of ['attempts','comparison','checks','regressions','effort']){
   const key=file+'.csv'
   const [dl]=await Promise.all([p.waitForEvent('download'),p.locator('[data-csv="'+key+'"]').click()])
   assert.equal(dl.suggestedFilename(),key)
   assert(fs.readFileSync(await dl.path()).equals(fs.readFileSync(join(out,key))))
  }
  await p.evaluate(()=>window.scrollTo(0,0))
  for(const width of [1024,768,412,375,340]){
   await p.setViewportSize({width,height:845})
   await columns()
   if(width===375){
    await screen('mobile')
    await p.locator('#ranking [data-id]').first().click()
    await p.locator('[data-view="quality"]').click()
    await screen('mobile-record')
    await p.locator('#dismiss').click()
   }
  }
  await p.setViewportSize({width:1440,height:1050})
  await p.emulateMedia({media:'print'})
  await p.evaluate(()=>document.fonts.ready)
  const layout=await p.evaluate(()=>[...document.querySelectorAll('.page')].map((page,i)=>{
   const b=page.querySelector('.p-body'),last=b.lastElementChild,rect=el=>el.getBoundingClientRect()
   const width=rect(b).width
   const free=rect(last).top-rect(last.previousElementSibling).bottom
   const extra=Math.max(...[...b.querySelectorAll('table,pre')].map(t=>rect(t).width-width),b.scrollWidth-b.clientWidth)
   return {page:i+1,overflow:Math.round(rect(last).bottom-rect(b).bottom),available:Math.round(free),extra:Math.round(extra)}
  }))
  console.log('Offline navigation and evidence',measured,'all five downloads match.')
  console.table(layout)
  const overflow=layout.filter(v=>v.overflow>1||v.extra>1)
  const filename=overflow.length?join(shots,'layout-check.pdf'):join(out,'benchmark.pdf')
  await p.pdf({path:filename,printBackground:true,preferCSSPageSize:true,tagged:true,outline:true})
  assert.equal(layout.length,7)
  assert.deepEqual(errors,[])
  assert.deepEqual(overflow,[],'layout exceeds content area')
  console.log('Verified',filename,fs.statSync(filename).size,'bytes')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
