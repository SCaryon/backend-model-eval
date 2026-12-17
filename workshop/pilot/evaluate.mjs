import assert from 'node:assert/strict'
import fs from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {root,read,hash,hashes,shaObj,stamp} from '../common.mjs'
import {configFile,dataDir,evidenceDir,validate,permitted} from './plan.mjs'
import {pilotFile,decisionFile,review,checkedDecision} from './gate.mjs'
import {campaignLock} from './collect.mjs'
import {collectAll} from './submission.mjs'
import {suite} from '../business/plan.mjs'
import {portable} from '../business/reference.mjs'
import {calibrate} from '../business/calibrate.mjs'
import {ledger,locked,serial,observe,guard} from '../runtime/observe.mjs'

export const extensionFile=root+'/expansion.json'
export function seriesSummary(phase,rows,config=hash(configFile)){
 const judged=rows.filter(r=>r.score)
 return {phase,config,rows,first:judged[0]?.started??null,
  finished:judged.at(-1)?.finished??rows.map(r=>r.m.finishedAt).sort().at(-1)??null,
  containers:rows.reduce((n,r)=>n+r.runs,0),proof:shaObj(rows.map(r=>[r.job.id,r.digest]))}
}
function batch(cfg,phase,book,live){
 const jobs=permitted(cfg,phase)
 const {list,periods}=collectAll(cfg,jobs)
 const latest=Math.max(...periods.map(t=>t[1]))
 const rows=[]
 for(const {job,m,changes} of list){
  const {id,task}=job
  if(live)console.log(stamp(),phase,'evaluate',id)
  let r=null
  if(m.submitted){
   const options={tests:true,transfer:portable(task,changes)}
   r=observe({id,task,overlay:changes,suite:suite(task),options,book,live})
   assert(Date.parse(r.started)>=latest)
  }else assert(!fs.existsSync(evidenceDir(id)))
  const submission=hashes(dataDir(id)),records=r?.records??{}
  const digest=shaObj({submission,records})
  const row={job,m,submission,records,digest,score:r?.score??null,runs:r?.runs??0,started:r?.started??null,finished:r?.finished??null}
  if(live)console.log('result',id,'wins',row.score?.wins,'race',row.score?.race?.pass,'transfer',row.score?.quality?.detected,'first',row.score?.main[0]?.issues[0]?.id)
  rows.push(row)
 }
 serial(book,periods)
 const out=seriesSummary(phase,rows)
 const file=phase==='pilot'?pilotFile:extensionFile
 if(live)locked(file,out)
 assert.deepEqual(read(file),out)
 return out
}
export function evaluate(phase,live=false){
 assert(['pilot','expansion'].includes(phase))
 return guard('evaluate-'+phase,live,()=>{
  assert(!fs.existsSync(campaignLock))
  const cfg=validate(),book=ledger()
  const calibration=calibrate(false,book)
  const pilot=batch(cfg,'pilot',book,phase==='pilot'&&live)
  if(phase==='pilot')return pilot
  const decision=checkedDecision()
  const extra=batch(cfg,'expansion',book,live)
  const all=[...cfg.jobs,...permitted(cfg,'expansion')]
  const dirs=fs.readdirSync(root+'/submissions').filter(p=>p!=='.DS_Store').sort()
  assert.deepEqual(dirs,all.map(j=>j.id).sort())
  const {periods}=collectAll(cfg,all)
  assert(extra.rows.every(r=>Date.parse(r.m.startedAt)>=Date.parse(decision.decidedAt)))
  assert.equal(serial(book,periods),calibration.boxes+pilot.containers+extra.containers)
  return extra
 })
}
export function decide(live=false){
 const pilot=evaluate('pilot',false)
 const gate=review(pilot)
 if(live&&!fs.existsSync(decisionFile))locked(decisionFile,{...gate,decidedAt:stamp()})
 return checkedDecision()
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [phase,mode]=process.argv.slice(2)
 assert(['check','run'].includes(mode))
 if(phase==='decide'){
  const d=decide(mode==='run')
  console.log('Decision',d.allowed,d.gates.map(g=>[g.task,g.ready,g.reason,g.evidence[0]]))
 }else{
  const out=evaluate(phase,mode==='run')
  console.log(phase,out.rows.length,out.containers,out.proof)
  if(phase==='pilot')console.log(review(out).gates.map(g=>[g.task,g.ready,g.valid,g.reason,g.evidence[0]]))
 }
}
