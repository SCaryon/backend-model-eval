import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {root,read,stamp,at} from '../common.mjs'
import {observe,ledger,serial,locked,guard,seriesProof} from '../runtime/observe.mjs'
import {names} from './catalog.mjs'
import {suite} from './plan.mjs'
import {fixture,clean,reference,portable} from './reference.mjs'
export const controls=root+'/controls.json'
export const groupsFor=t=>['clean','starter','alt','control',...names(t)]
export function checkControl(task,key,r){
 const s=r.score
 assert(s.built&&s.race&&!s.race.race&&s.main.length===3,r.id)
 assert.equal(s.vet,['clean','starter','alt'].includes(key)?true:null,r.id)
 assert(s.main.every(x=>x.checks>0&&!x.reason)&&s.race.checks>0&&!s.race.reason,r.id)
 if(['clean','control','alt'].includes(key)){
  assert(s.ready,r.id)
  if(key==='clean'){
   assert(s.tested.old&&s.tested.pass&&s.quality.valid)
   assert.equal(s.quality.detected,4)
  }
 }else if(key==='starter'){
  assert(s.tested.old&&s.tested.added.length===0)
  assert.equal(at(r.id,'self').exit,0)
  assert.equal(s.wins,task==='perf'?3:0)
  assert.equal(s.race.pass,task==='perf')
  assert(!s.ready)
 }else{
  assert(!s.ready&&!s.wins&&!s.race.pass,r.id)
  const points=s.recurring.filter(p=>p.startsWith(key+'-'))
  assert(points.length&&s.race.issues.some(e=>points.includes(e.id)),r.id+' '+key)
 }
 if(s.load){
  assert.equal(s.load.rounds.length,5)
  assert.equal(s.load.wins,key==='starter'?0:5,r.id+' load')
  assert(!s.load.wrong)
 }
}
export function calibrate(live=false,book=ledger()){
 const rows=[]
 for(const task of ['perf','stream'])for(const key of groupsFor(task)){
  const id='ref-'+task+'-'+key
  if(live)console.log(stamp(),id)
  const tests=['clean','starter','alt'].includes(key)
  const overlay=key==='starter'?{}:tests?{...clean(task,key==='alt'),...fixture(task)}:reference(task,key)
  const options={tests,load:task==='perf'&&tests,transfer:key==='clean'?portable(task,overlay):null}
  const r=observe({id,task,overlay,book,live,options,suite:suite(task)})
  if(live){
   const s=r.score
   console.log('wins',s.wins,'race',s.race?.pass,'regressions',s.quality?.detected,s.quality?.rows.filter(v=>v.state!=='caught'),s.main[0]?.issues[0]?.id)
   if(s.load)console.table(s.load.rounds.map(({seed,pass,error,p99us,rssKiB,pagesSec})=>({seed,pass,error,p99us,rssKiB,pagesSec})))
  }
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
