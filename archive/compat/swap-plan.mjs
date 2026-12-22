import {historicalHash} from './archive.mjs'
import assert from 'node:assert/strict'
import {hash,read} from './catalog.mjs'
export const runner='compat/transition-worker.mjs'
export const sources=[runner,'compat/swaps.mjs','compat/swap-plan.mjs','compat/runtime.mjs','compat/judge.mjs','compat/plan.json','stage1/lab.mjs']
export function swapPlan(legacy=false){
 const plan=read(legacy?'runs/matrix-101/plan.json':'compat/plan.json')
 const families=[...new Set(plan.candidates.map(m=>m.name))]
 const trials=[]
 function register(first,second){
  assert.equal(first.name,second.name)
  assert(first.id===second.id||first.effort==='medium'||second.effort==='medium')
  for(const test of ['wallet','notify']){
   const from=first.id,to=second.id
   trials.push({id:from+'-to-'+to+'-'+test,model:first.name,from,to,test})
  }
 }
 for(const x of plan.candidates)register(x,x)
 for(const name of families){
  const options=plan.candidates.filter(x=>x.name===name)
  const medium=options.find(x=>x.effort==='medium')
  assert(medium)
  for(const alt of options.filter(x=>x!==medium)){
   register(medium,alt)
   register(alt,medium)
  }
 }
 assert.equal(new Set(trials.map(x=>x.id)).size,trials.length)
 assert.equal(trials.length,98)
 return {seed:101,method:'Every submission compared with itself first. Each non-medium submission then replaces its own family medium, and vice versa. One effective debit or one accepted notification with a missing receipt per new database. Unscored.',trials,hashes:Object.fromEntries(sources.map(x=>[x,legacy?historicalHash(x):hash(x)]))}
}
