const {chromium}=require('/Users/scaryon/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const {pathToFileURL}=require('node:url')
const {resolve}=require('node:path')
const assert=require('node:assert/strict')
const fs=require('node:fs')
;(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
 try{
  const p=await browser.newPage({offline:true,viewport:{width:1280,height:915}})
  const errors=[];p.on('pageerror',e=>errors.push(e.message))
  const folder=resolve('output/对账遗留代码对照')
  const data=JSON.parse(fs.readFileSync(folder+'/data.js','utf8').trim().slice('window.receive('.length,-2))
  await p.goto(pathToFileURL(folder+'/index.html').href)
  await p.waitForSelector('tbody button',{timeout:7000})
  assert.equal(await p.locator('#rows button').count(),8)
  assert.equal(await p.locator('#rows tr').count(),4)
  for(const family of ['Neon','Carbon','Helium','Hydrogen']){
   await p.selectOption('#filter',family)
   assert.equal(await p.locator('#rows button').count(),2)
   for(const key of ['A','B']){
    const id=family.toLowerCase()+'-'+key
    const item=data.rows.find(x=>x.id===id)
    await p.locator('button[data-id="'+id+'"]').click()
    assert((await p.locator('#detail').innerText()).includes(family))
    if(item.cases){
     assert.equal(await p.locator('#detail p').first().locator('.pill').count(),12)
     assert.equal(await p.locator('#detail p').first().locator('.pill.ok').count(),item.core+item.effects+Number(item.mixed))
     for(const link of await p.locator('#detail a').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('href'))))assert(fs.existsSync(folder+'/'+link))
    }
   }
  }
  await p.selectOption('#filter','')
  console.log(await p.locator('#state').innerText(),await p.locator('#summary').innerText())
  if(data.closed){
   assert.equal(await p.locator('#rows button.ok').count(),data.rows.filter(r=>r.accepted).length)
   assert(await p.locator('#headline').isVisible())
   assert((await p.locator('#headline').innerText()).includes('遗留耦合'))
  }
  await p.screenshot({path:process.env.LAB+'/board.png',fullPage:true})
  await p.setViewportSize({width:390,height:844})
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2))
  await p.locator('button[data-id="neon-B"]').click()
  assert((await p.locator('#detail').innerText()).includes('遗留耦合'))
  assert.deepEqual(errors,[])
  console.log('OK: paired rows, 8 details, links, filters and narrow viewport')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
