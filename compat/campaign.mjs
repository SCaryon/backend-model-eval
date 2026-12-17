// One coding session per configured entry. Never restart a started session.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {existsSync} from 'node:fs'
import {read,hash,hashes} from './catalog.mjs'

const [batch,intent]=process.argv.slice(2)
assert.match(batch||'',/^[a-z0-9-]{2,45}$/)
assert.equal(intent,'--live-once','explicit --live-once required')
const dir='runs/'+batch+'/'
const plan=read(dir+'plan.json'), input=read(dir+'inputs.json')
assert.equal(input.plan,hash('compat/plan.json'))
assert.deepEqual(input.runnerFiles,hashes())
assert.equal(plan.attempts,1)
assert.deepEqual(plan.candidates.map(c=>c.id),plan.models)
assert.equal(new Set(plan.models).size,plan.models.length)
assert(input.availability.every(x=>x.listed))
const tools=read('.local/'+batch+'-tools.json')
for(const [name,file] of Object.entries(tools))assert.equal(hash(file),input.cli[name].sha256)

const run=id=>new Promise((resolve,reject)=>{
 const child=spawn(process.execPath,['compat/collect.mjs',batch,id],{stdio:'inherit'})
 child.once('error',reject)
 child.once('exit',code=>resolve(code))
})
async function collect(tool) {
 const queue=plan.candidates.filter(c=>c.tool===tool&&!existsSync(dir+c.id))
 const order=['high','max','xhigh','medium','low','ultra']
 queue.sort((a,b)=>order.indexOf(a.effort)-order.indexOf(b.effort))
 let failed=0
 async function lane(){
  while(queue.length&&failed<2){
   const {id}=queue.shift()
   const code=await run(id)
   if(code!==0){failed++;process.exitCode=1}
   console.log('finished',id,code,new Date().toISOString())
  }
 }
 await Promise.all(Array.from({length:plan.maxConcurrentPerCLI},lane))
}
await Promise.all(['agy','codex'].map(collect))
