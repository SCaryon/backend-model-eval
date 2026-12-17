import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {root,read,stamp,at,series} from '../common.mjs'
import {guard,ledger,observe,serial,seriesProof,locked} from '../runtime/observe.mjs'
import {cases,reference,fixture,instrument,variants} from './reference.mjs'
import {suite} from './grade.mjs'
export const controls=root+'/desk-controls.json'
export const checkCases=[...cases,'starter']
export function calibrate(live=false,book=ledger()){
 const rows=[]
 for(const variant of checkCases){
  const id='dcheck-'+variant
  if(live)console.log(stamp(),id)
  const overlay={...(variant==='starter'?{}:reference(variant)),...fixture()}
  const options={tests:true,transfer:variant==='control'?instrument(overlay):null}
  const r=observe({id,task:'desk',overlay,suite,options,book,live})
  const s=r.score
  assert(s.built&&s.vet&&s.race&&!s.race.race&&s.main.length===3&&s.tested.old,id)
  if(variant==='control'){
   assert(s.ready&&s.quality.detected===Object.keys(variants).length,id)
   assert.equal(s.quality.runs,cases.length*series.length)
  }else{
   assert(!s.tested.pass&&s.wins===0&&!s.race.pass,id)
   for(const v of variant==='starter'?Object.keys(variants):[variant]){
    assert(s.recurring.some(key=>key.startsWith(v+'-')),id+' missing expected '+v)
    assert([...s.main,s.race].every(t=>t.groups[v]?.bad>0&&!t.reason),id)
   }
  }
  if(live)console.log(id,'bad',s.main.map(q=>q.issues.length),'race',s.race.pass,'tests caught',s.quality?.detected)
  rows.push(r)
 }
 serial(book)
 const proof=seriesProof(rows)
 if(live)locked(controls,proof)
 assert.deepEqual(proof,read(controls))
 return proof
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const live=process.argv[2]==='run'
 const c=guard('calibrate-desk',live,()=>calibrate(live))
 console.log(c.rows.length,'controls',c.boxes,'containers',c.proof)
}
