const {chromium}=require('/Users/scaryon/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const {pathToFileURL}=require('node:url')
const {resolve}=require('node:path')
const assert=require('node:assert/strict')
;(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
 try{
  const p=await browser.newPage({offline:true,viewport:{width:1280,height:850}})
  const errors=[];p.on('pageerror',e=>errors.push(e.message))
  await p.goto(pathToFileURL(resolve('output/新题修订与试跑/index.html')).href)
  await p.waitForSelector('tbody button',{timeout:7000})
  for(const [v,n]of [['all',24],['bill',12],['im',8],['move',4]]){
   await p.selectOption('#filter',v)
   assert.equal(await p.locator('#body tr').count(),4)
   assert.equal(await p.locator('#body button').count(),n)
   await p.locator('#body button').first().click()
   assert((await p.locator('#detail').innerText()).includes('尝试'))
  }
  await p.selectOption('#filter','all')
  console.log(await p.locator('#state').innerText(),await p.locator('#summary').innerText())
  if(await p.locator('#recap').isVisible()){
   assert.equal(await p.locator('.scroll .ac').count(),23)
   assert.equal(await p.locator('.scroll .fail').count(),1)
   assert((await p.locator('button[data-id="hydrogen-L"]').innerText()).includes('文件违规'))
   await p.locator('button[data-id="hydrogen-L"]').click()
   assert((await p.locator('#detail').innerText()).includes('4 / 4'))
  }
  if(await p.locator('.scroll .ac').count()){
   await p.locator('.scroll .ac').first().click()
   assert((await p.locator('#detail').innerText()).includes('业务检查'))
  }
  await p.screenshot({path:process.env.LAB+'/desktop.png',fullPage:true})
  await p.setViewportSize({width:390,height:844})
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2))
  await p.locator('tbody button').last().click()
  assert((await p.locator('#detail').innerText()).includes('迁移'))
  assert.deepEqual(errors,[])
  console.log('OK: desktop, narrow display, task filters, details')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
