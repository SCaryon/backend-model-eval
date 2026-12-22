import {paymentScenario} from './payment.mjs'
import {handovers,handover} from './handover.mjs'
import {registerHooks} from 'node:module'
import assert from 'node:assert/strict'
import {base,compat,isolation,pinned,hash,hashes,digest} from './catalog.mjs'
import {compatibility,historical} from './compatibility.mjs'
import {combinations} from './catalog.mjs'
import {mixed} from './mixed.mjs'
import {registry} from './adapter.mjs'
import {isolationProbe,fixture} from './isolation.mjs'
import {execute} from './runtime.mjs'
const job=JSON.parse(process.argv[2])
assert.equal(job.runtime,digest(JSON.stringify(hashes())))
for(const [f,sha] of Object.entries(pinned))assert.equal(hash(f),sha)
const id=job.id
let exercise
if(id==='DEF04-before'||id==='DEF04-after'){
 exercise=paymentScenario(id.slice(6))
}else if(handovers.includes(id)){
 exercise=handover(job)
}else if(compat.includes(id)){
 if(id==='CX07')job.seedRow=historical()
 exercise=compatibility(id)
}else if(Object.hasOwn(combinations,id)){
 exercise=mixed(id)
}else if(isolation.includes(id)){
 job.seedRow=fixture(id)
 exercise=isolationProbe(id)
}else{
 assert(base.includes(id))
 const source=new URL(id==='R03'?'../stage1/r03.mjs':'../stage1/verify.mjs',import.meta.url)
 const hook=registerHooks({resolve(specifier,context,next){
  if(specifier==='./run.mjs' && context.parentURL===source.href)
   return {shortCircuit:true,url:new URL('./adapter.mjs',import.meta.url).href}
  return next(specifier,context)
 }})
 try{await import(source.href)}finally{hook.deregister()}
 exercise=registry.get(id)
}
assert.equal(typeof exercise,'function')
await execute(job,exercise)
if(process.connected)process.disconnect()
