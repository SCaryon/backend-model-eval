// Optional renderer and interaction checks. Only the offline report is loaded.
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright')
const assert=require('node:assert/strict')
const {resolve}=require('node:path')
const {pathToFileURL}=require('node:url')
const fs=require('node:fs')
const final=process.argv[2]==='final'
const folder=final?'reports/effort-102':'.local/edition-preview'
const dest=final?'output/pdf/后端模型评测-v1.2.0.pdf':'tmp/pdfs/v12-preview.pdf'
const source=JSON.parse(fs.readFileSync(folder+'/summary.json'))
assert.equal(source.preview,!final)
const html=pathToFileURL(resolve(folder,'index.html')).href
;(async()=>{
 fs.mkdirSync('tmp/pdfs',{recursive:true})
 fs.mkdirSync('output/pdf',{recursive:true})
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--disable-background-networking']})
 try {
  const p=await b.newPage({offline:true,locale:'zh-CN',viewport:{width:1440,height:1000}})
  const errors=[]
  p.setDefaultTimeout(5000)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('request',r=>{if(!r.url().startsWith('file:')&&!r.url().startsWith('data:'))errors.push(r.url())})
  await p.goto(html)
  await p.evaluate(()=>document.fonts.ready)
  assert.deepEqual(errors,[])
  assert.equal(await p.locator('#score tbody tr').count(),source.tally.planned)
  const widths=async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  await widths()
  const shot=async name=>p.screenshot({path:'tmp/pdfs/v12-'+name+'.png',fullPage:false})
  await shot('desktop')
  await p.selectOption('#hits','8')
  const selection=source.models.filter(m=>m.phase==='done'&&m.delivery==='complete'&&m.business.pass===28&&m.isolated&&m.probes.count===8)
  assert.equal(await p.locator('#score tbody tr').count(),selection.length)
  await p.selectOption('#sort','elapsed')
  await p.click('#reset')
  for(const model of source.models.filter(m=>m.cases)){
   await p.locator('#score button[data-id="'+model.id+'"]').click()
   assert.equal(await p.locator('#detail details').count(),Object.keys(model.cases).length)
   assert((await p.locator('#body').textContent()).includes(model.source['service.go']))
   await p.click('#close')
  }
  if(await p.locator('#slider').count()){
   await p.locator('#slider').evaluate(el=>{el.value=el.max;el.dispatchEvent(new Event('input',{bubbles:true}))})
   assert.equal(await p.locator('#playback .dotgrid span').count(),240)
   assert.equal(await p.locator('#playback h3').filter({hasText:'120 / 120'}).count(),2)
   await p.click('#play')
   await p.waitForFunction(()=>document.getElementById('play').textContent==='暂停'||+document.getElementById('slider').value===+document.getElementById('slider').max)
  }
  await p.setViewportSize({width:390,height:844})
  await p.reload()
  await p.evaluate(()=>{document.documentElement.style.scrollBehavior='auto';scrollTo(0,0)})
  await widths()
  await shot('mobile')
  await p.locator('#score button').first().click()
  await widths()
  await p.click('#close')
  await p.setViewportSize({width:1440,height:1000})
  await p.emulateMedia({media:'print'})
  await p.reload()
  await p.evaluate(()=>document.fonts.ready)
  const pages=await p.locator('section').evaluateAll(nodes=>nodes.map(n=>{
   const f=n.querySelector('footer'), areas=[...n.children].filter(x=>x!==f&&x.offsetHeight>0)
   const gap=f.getBoundingClientRect().top-Math.max(...areas.map(x=>x.getBoundingClientRect().bottom))
   return {name:n.id,gap:Math.round(gap),overflow:n.scrollHeight-n.offsetHeight,
    width:Math.max(n.scrollWidth-n.offsetWidth,...[...n.querySelectorAll('.scroll')].map(t=>t.scrollWidth-t.clientWidth))}
  }))
  console.log(pages)
  assert.equal(pages.length,6)
  assert.deepEqual(errors,[])
  if(final)assert(pages.every(x=>x.gap>=1&&x.overflow<=1&&x.width<=1),'print layout overflow')
  await p.pdf({path:dest,format:'A4',printBackground:true,preferCSSPageSize:true,tagged:true,outline:true})
  console.log(dest)
 } finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
