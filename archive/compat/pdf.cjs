// Render the same offline dashboard using its seven-page print stylesheet.
const fs=require('node:fs')
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright')
const {pathToFileURL}=require('node:url')
const {resolve}=require('node:path')
const assert=require('node:assert/strict')
;(async()=>{
 const final=process.argv[2]==='final'
 const folder=final?'reports/effort-101':'.local/report-preview'
 const dest=final?'output/pdf/后端模型多档实测.pdf':'tmp/pdfs/preview.pdf'
 fs.mkdirSync('tmp/pdfs',{recursive:true})
 fs.mkdirSync('output/pdf',{recursive:true})
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--disable-background-networking']})
 try{
  const p=await b.newPage({locale:'zh-CN',offline:true})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  await p.emulateMedia({media:'print'})
  await p.goto(pathToFileURL(resolve(folder,'index.html')).href)
  await p.evaluate(()=>document.fonts.ready)
  const pages=await p.locator('.sheet').evaluateAll(nodes=>nodes.map(n=>{
   const footer=n.querySelector('.pf')
   const bottom=footer.previousElementSibling.getBoundingClientRect().bottom
   const gap=footer.getBoundingClientRect().top-bottom
   return {heading:n.querySelector('h1').textContent,free:Math.round(gap),height:n.offsetHeight,overflow:n.scrollHeight-n.offsetHeight,width:n.scrollWidth-n.offsetWidth}
  }))
  console.log(pages)
  assert.equal(pages.length,7)
  assert(!errors.length,errors.join(' / '))
  await p.pdf({path:dest,format:'A4',printBackground:true,preferCSSPageSize:true,tagged:true,outline:true})
  assert(pages.every(pg=>pg.free>=0&&pg.overflow<=1&&pg.width<=1),'page overflow')
  console.log(dest)
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
