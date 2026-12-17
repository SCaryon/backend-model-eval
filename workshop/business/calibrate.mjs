import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {root,tasks,read,stamp,at} from '../common.mjs'
import {observe,ledger,serial,locked,guard,seriesProof} from '../runtime/observe.mjs'
import {cause,names} from './catalog.mjs'
import {suite} from './plan.mjs'
import {fixture,clean,reference,portable} from './reference.mjs'
export const controls=root+'/controls.json'
export const groupsFor=t=>['clean','control','starter',...names(t)]
export function checkControl(task,key,r){
 const s=r.score
 assert(s.built&&s.race&&!s.race.race&&s.main.length===3,r.id)
 assert.equal(s.vet,['clean','starter'].includes(key)?true:null,r.id)
 assert(s.main.every(x=>x.checks>0&&!x.reason)&&s.race.checks>0&&!s.race.reason,r.id)
 if(key==='clean'||key==='control'){
  assert(s.ready,r.id)
  if(key==='clean'){
   assert(s.tested.old&&s.tested.pass&&s.quality.valid)
   assert.equal(s.quality.detected,names(task).length)
  }
 }else{
  assert(!s.ready&&!s.wins&&!s.race.pass,r.id)
  if(key==='starter'){
   assert(s.tested.old&&!s.tested.added.length)
   assert.equal(at(r.id,'self').exit,0)
  }
  for(const group of key==='starter'?cause[task]:[key]){
   const points=s.recurring.filter(p=>p.startsWith(group+'-'))
   assert(points.length&&s.race.issues.some(e=>points.includes(e.id)),r.id+' '+group)
  }
 }
}
export function calibrate(live=false,book=ledger()){
 const rows=[]
 for(const task of tasks)for(const key of groupsFor(task)){
  const id='ref-'+task+'-'+key
  if(live)console.log(stamp(),id)
  const run=key==='clean'
  const overlay=run?{...clean(task),...fixture(task)}:key==='starter'?{}:reference(task,key)
  const options={tests:run||key==='starter',transfer:run?portable(task,overlay):null}
  const r=observe({id,task,overlay,book,live,options,suite:suite(task)})
  if(live&&run)console.log('verified root',r.score.wins,'race',r.score.race?.pass,'regressions',r.score.quality?.detected,r.score.quality?.rows.filter(v=>v.state!=='caught'),r.score.main[0]?.issues.slice(0,2))
  checkControl(task,key,r)
  rows.push(r)
 }
 const summary=seriesProof(rows)
 assert.equal(serial(book),summary.boxes)
 if(live)locked(controls,summary)
 assert.deepEqual(read(controls),summary)
 return summary
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const mode=process.argv[2]
 assert(['run','check'].includes(mode))
 const s=guard('controls',mode==='run',()=>calibrate(mode==='run'))
 console.log(s.rows.length,'control configurations',s.boxes,'containers',s.proof)
}
