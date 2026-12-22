import assert from 'node:assert/strict'
import {txt,external,at,series} from '../common.mjs'
import {fixture,portable} from '../business/reference.mjs'
import {names} from '../business/catalog.mjs'

export const task='restore',prefix='relay-'
export const before='relay-check-before',child='relay-check-child',plain='relay-check-plain'
export const controls=[before,child,plain]
export function childTests(){
 const f=fixture(task)['checks_test.go']
 return {'checks_test.go':f.replace('func TestShift(','func verifyShift(').replace('func TestKeepDisplay(','func verifyDisplay('),
  'handover_test.go':txt('workshop/relay/child.go.txt')}
}
export function pack(overlay){
 const original=portable(task,overlay)
 const [key]=Object.keys(original).filter(k=>external(k)&&!Object.hasOwn(overlay,k))
 assert(key&&original[key].includes('func TestMain('))
 return {...original,[key]:txt('workshop/relay/wrapper.go.txt')}
}
export function processEvidence(id){
 const details={}
 for(const v of ['control',...names(task)]){
  details[v]=series.map(n=>{
   const r=at(id,'probe-'+v+'-'+n)
   const counts=[...r.stdout.matchAll(/^PROCESS_COUNTS (\d+) (\d+) (\d+)$/gm)]
   const hits=[...r.stdout.matchAll(/^OBSERVED_VARIANT (\w+) (\d+)$/gm)]
   if(r.error||r.oom||![0,1].includes(r.exit))return {invalid:true}
   assert.equal(counts.length,1,id+' '+v+' child marker')
   assert.equal(hits.length,1,id+' '+v+' marker')
   assert.equal(hits[0][1],v)
   const [children,direct,indirect]=counts[0].slice(1).map(Number)
   assert.equal(direct+indirect,Number(hits[0][2]))
   if(!children)assert.equal(indirect,0)
   if(v==='control')assert.equal(direct+indirect,0)
   return {children,direct,indirect}
  })
 }
 return details
}
