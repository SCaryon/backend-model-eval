// Maintainer-only print step, always offline. The shipped HTML is self contained.
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {resolve,join}=require('node:path')
const {pathToFileURL}=require('node:url')
const root='reports/lab-150',screens='.local/lab-screens'
fs.mkdirSync(screens,{recursive:true})
;(async()=>{
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args:['--disable-background-networking','--disable-component-update','--no-first-run']})
 try{
 const ctx=await b.newContext({offline:true,acceptDownloads:true,locale:'zh-CN',viewport:{width:1400,height:980}})
 const p=await ctx.newPage(),errors=[]
 p.setDefaultTimeout(6000)
 p.on('pageerror',e=>errors.push(e.message))
 p.on('request',r=>{if(!/^(file|blob|data):/.test(r.url()))errors.push(r.url())})
 p.on('console',e=>{if(e.type()==='error')errors.push(e.text())})
 await p.goto(pathToFileURL(resolve(root,'index.html')).href)
 await p.evaluate(()=>document.fonts.ready)
 const image=(name,fullPage=false)=>p.screenshot({path:join(screens,name+'.png'),fullPage})
 const click=sel=>p.locator(sel).first().click()
 const width=async()=>{
  const m=await p.evaluate(()=>({view:window.innerWidth,body:document.body.scrollWidth,document:document.documentElement.scrollWidth,
   overflow:[...document.querySelectorAll('.cols,.intro,.score-btn,.scene,.delta,.panelbar,.seg,.topbar,.download,#record-nav,.verdict,.pick')].filter(e=>e.clientWidth>0&&e.scrollWidth>e.clientWidth+3).map(e=>e.id||e.className)}))
  assert(m.view>=Math.max(m.body,m.document)-1&&!m.overflow.length,JSON.stringify(m))
 }
 assert.deepEqual(errors,[])
 await image('desktop');await image('all',true)
 await width()
 const initial=await p.evaluate(()=>JSON.parse(document.getElementById('payload').textContent).d)
 assert.equal(await p.locator('.score-btn').count(),12)
 for(const name of ['lines','tests','output','seconds']){
  const sel='[data-metric="'+name+'"]'
  await click(sel);assert.equal(await p.getAttribute(sel,'aria-pressed'),'true')
  await width()
 }
 for(const row of initial.matrix){
  await click('[data-case="'+row.key+'"]')
  assert((await p.innerText('#scene-detail')).includes(initial.matrix.find(x=>x.key===row.key).key+'-'))
  await click('summary')
  assert((await p.innerText('#scene-detail pre')).includes('"actual"'))
 }
 await click('[data-case="page"]')
 for(const value of ['low','high','partial','ready','all']){
  await p.selectOption('#filter',value)
  const n=await p.locator('#matrix tbody tr').count()
  assert.equal(n,({low:6,high:6,partial:0,ready:12,all:12})[value])
 }
 await click('[data-variant="terminal"]')
 assert.equal(await p.locator('#test-terminal.focus').count(),1)
 await click('#dismiss')
 const audit=await p.evaluate(()=>{
  const get=id=>document.getElementById(id)
  const btn=s=>document.querySelector(s).click()
  const list=s=>[...document.querySelectorAll(s)]
  const must=(x,msg)=>{if(!x)throw Error(msg)}
  const {d,files}=JSON.parse(get('payload').textContent)
  let rows=0,anchors=0,paths=0
  for(const r of d.rows){
   btn('.score-btn[data-id="'+r.id+'"]')
   must(get('record').open&&get('record-id').innerText===r.id,'record '+r.id)
   must(list('#record-body tbody tr').length===9,'missing groups')
   for(const code of ['tests','extra']){
    btn('[data-sub="'+code+'"]')
    const variants=code==='tests'?r.diagnoses:r.near
    must(list('.verdict').length===variants.length,'variants')
    for(const v of variants){
     if(!v.line)continue
     btn('#test-'+v.variant+' [data-jump]')
     const [name,n]=v.line.split(':')
     const line=get('record-body').querySelector('.highlight')
     must(line&&line.dataset.line===n&&get('file').selectedOptions[0].text.includes(name),r.id+' '+v.line)
     const src=files[r.id].find(f=>f.path===name).rows.find(row=>row[1]===Number(n))[2]
     must(line.querySelector('code').textContent===src,'line content')
     anchors++;btn('[data-sub="'+code+'"]')
    }
   }
   btn('[data-sub="code"]')
   btn('[data-code="diff"]')
   for(const [i,f] of files[r.id].entries()){
    const input=get('file');input.value=String(i);input.dispatchEvent(new Event('change',{bubbles:true}))
    must(list('.code .ins').length===f.add&&list('.code .del').length===f.del,'diff count '+f.path)
    btn('[data-code="final"]')
    must(list('.code .line').length===f.rows.filter(a=>a[1]).length,'final lines '+f.path)
    btn('[data-code="diff"]');paths++
   }
   rows++;btn('#dismiss')
  }
  return {rows,anchors,paths}
 })
 assert.equal(audit.rows,12)
 assert.equal(audit.anchors,initial.total.caught+initial.total.near)
 assert.equal(audit.paths,initial.rows.reduce((n,r)=>n+r.files.length,0))
 await click('[data-tab="old"]')
 for(const task of ['stream','folio']){
  await click('[data-old="'+task+'"]')
  await width()
  const found=await p.evaluate(()=>{
   let n=0
   for(const x of document.querySelectorAll('[data-open="old"]')){
    x.click()
    if(document.getElementById('record-id').textContent!==x.dataset.id)throw Error(x.dataset.id)
    document.querySelector('#dismiss').click();n++
   }
   return n
  })
  assert.equal(found,12)
 }
 await image('old',true)
 await click('[data-tab="methods"]');await width()
 await click('#methods summary')
 assert.equal(await p.locator('#methods tbody tr').count(),23)
 await click('#methods summary')
 await image('methods',true)
 const keys=await p.locator('[data-csv]').evaluateAll(xs=>xs.map(b=>b.dataset.csv))
 assert.equal(keys.length,9)
 for(const k of keys){
  const [dl]=await Promise.all([p.waitForEvent('download'),click('[data-csv="'+k+'"]')])
  assert.equal(dl.suggestedFilename(),k)
  assert(fs.readFileSync(await dl.path()).equals(fs.readFileSync(join(root,k))),k)
 }
 for(const n of [1100,970,820,768,685,520,412,375,340,320]){
  await p.setViewportSize({width:n,height:856})
  for(const tab of ['old','methods','pilot']){await click('[data-tab="'+tab+'"]');await width()}
  if(n===375)await image('mobile')
  await click('.score-btn')
  await width()
  await click('[data-sub="extra"]')
  await width()
  if(n===375)await image('mobile-detail')
  await click('[data-jump]')
  await width()
  if(n===375)await image('mobile-code')
  await p.keyboard.press('Escape')
  assert(!await p.locator('dialog').isVisible())
 }
 console.log('Offline UI',audit,keys.length,'CSV downloads, 24 old records, 10 responsive widths')
 await p.setViewportSize({width:1400,height:1000})
 await p.emulateMedia({media:'print'})
 await p.evaluate(()=>document.fonts.ready)
 const layout=await p.evaluate(()=>[...document.querySelectorAll('.page')].map((pg,i)=>{
  const body=pg.querySelector('.p-body'),end=body.lastElementChild,b=e=>e.getBoundingClientRect()
  return {page:i+1,free:Math.round(b(end).top-b(end.previousElementSibling).bottom),extra:Math.round(b(end).bottom-b(body).bottom),
   wide:Math.max(body.scrollWidth-body.clientWidth,...[...body.querySelectorAll('table,code')].map(x=>Math.round(b(x).right-b(body).right)))}
 }))
 console.table(layout)
 const bad=layout.filter(g=>g.extra>1||g.wide>1||g.free<5)
 const file=bad.length?join(screens,'preview.pdf'):join(root,'benchmark.pdf')
 await p.pdf({path:file,printBackground:true,preferCSSPageSize:true,tagged:true,outline:true})
 assert.equal(layout.length,7);assert.deepEqual(errors,[]);assert.deepEqual(bad,[],'print content overflow')
 console.log('Verified',file,fs.statSync(file).size)
 }finally{await b.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
