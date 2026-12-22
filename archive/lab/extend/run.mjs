import fs from 'node:fs'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {variants} from '../../repair/lib.mjs'
import {reference} from '../../repair/control/source.mjs'
import {light} from '../../repair/results.mjs'
import {submission} from '../../repair/audit.mjs'
import {root,oldTag,oldRevision,limits,read,write,hash,hashes,manifest,list,stamp,shaObj,series} from '../common.mjs'
import {ledger,observe,seriesProof,serial,guard,locked} from '../runtime/observe.mjs'
import {stream,streamGroups,inspectStream} from './stream.mjs'
import {folio,folioGroups,inspectFolio} from './folio.mjs'
const modes=['folio','stream']
const required={folio:{gap:'continuity',memo:'warm',member:'roles',export:'download'},stream:{cancel:'generation',pending:'generation',detach:'live',join:'drain'}}
export const suites={folio:{plan:folio,groups:folioGroups,grade:inspectFolio},stream:{plan:stream,groups:streamGroups,grade:inspectStream}}
export const planFile=root+'/extension-plan.json',controlFile=root+'/extension-controls.json',outFile=root+'/extension.json'
export function basis(){
 const old=light()
 assert.equal(old.root,'d8d2e71edc4a2b6f7547ece3a7ac5bfb6c4cffb78845322ff8ed69ebbc0a5a5a')
 assert.equal(old.rows.length,24)
 assert(old.rows.every(r=>r.score.ready))
 const profiles=old.rows.map(({job,m,digest})=>({id:job.id,task:job.task,profile:job.profile,n:job.n,source:m.frozen,oldDigest:digest}))
 const programs=manifest(['lab/common.mjs','stage1/Dockerfile','lab/extension.md','field/lib.mjs','repair/lib.mjs',
  'repair/results.mjs','repair/audit.mjs','repair/plan.mjs','runs/repair-140/inputs.json','runs/repair-140/observations.json',
  'runs/repair-140/expansion.json','runs/repair-140/evidence.sha256',...list('lab/runtime','lab/extend','repair/control','repair/judge')])
 const inputs=Object.fromEntries(modes.map(t=>[t,[...series.map(n=>suites[t].plan(n,false)),suites[t].plan(1,true)].map(p=>({signature:p.signature,meta:p.meta}))]))
 return {old,description:{oldTag,oldRevision,oldRoot:old.root,profiles,programs,inputs,limits}}
}
function controls(book,live){
 const rows=[]
 for(const task of modes)for(const v of ['control','starter',...Object.keys(variants[task])]){
  const id='xcheck-'+task+'-'+v
  if(live)console.log('control',stamp(),id)
  const overlay=v==='starter'?{}:reference(task,v)
  const r=observe({id,task,overlay,suite:suites[task],book,live})
  const s=r.score
  assert(s.built&&s.race&&s.main.length===3)
  if(v==='control')assert(s.ready,id+' must pass all observations')
  else{
   assert(s.wins===0&&s.recurring.length>0,'missed '+id)
   if(v!=='starter')assert(s.main.every(round=>round.groups[required[task][v]]?.bad>0),'wrong signal '+id)
  }
  if(live)console.log('rounds',s.wins,'persistent',s.recurring.slice(0,3))
  rows.push(r)
 }
 return seriesProof(rows)
}
export function audit(mode='check'){
 const live=['calibrate','run'].includes(mode)
 return guard('extension-'+mode,live,()=>{
  const {old,description}=basis()
  const book=ledger()
  const c=controls(book,mode==='calibrate')
  serial(book)
  if(mode==='calibrate')locked(controlFile,c)
  assert.deepEqual(read(controlFile),c)
  const spec={...description,calibration:hash(controlFile)}
  if(mode==='calibrate'&&!fs.existsSync(planFile))write(planFile,{frozenAt:stamp(),...spec})
  const {frozenAt,...found}=read(planFile)
  assert.deepEqual(found,spec)
  assert(Date.parse(frozenAt)>=Date.parse(c.finished))
  if(mode==='calibrate')return c
  const results=[]
  for(const {job} of old.rows){
   const {m,changes}=submission(job,old.cfg)
   assert(m.submitted)
   const id='x-'+job.id
   if(live)console.log('checking',stamp(),id)
   const r=observe({id,task:job.task,overlay:changes,suite:suites[job.task],live,book})
   assert(Date.parse(r.started)>=Date.parse(frozenAt))
   if(live)console.log('complete',id,r.score.wins,'race',r.score.race?.pass,'recurring',r.score.recurring.slice(0,4))
   results.push(r)
  }
  const summary={plan:hash(planFile),...seriesProof(results)}
  assert.equal(serial(book),c.boxes+summary.boxes)
  if(live)locked(outFile,summary)
  assert.deepEqual(read(outFile),summary)
  return summary
 })
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const mode=process.argv[2]
 assert(['calibrate','run','check'].includes(mode))
 const data=audit(mode)
 console.log(mode,data.boxes,'containers',data.rows.length,'artifacts',data.rows.filter(r=>r.score.ready).length,'both passed',data.proof)
}
