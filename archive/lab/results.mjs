// Compact verification reconstructs all published aggregates using sealed
// observations. Full verification replays the judges without running Go.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {root,raw,read,hash,hashes,txt,shaObj,series,tree} from './common.mjs'
import {seriesProof,locked} from './runtime/observe.mjs'
import {basis,controlFile,planFile,outFile,audit as regradeExtension} from './extend/run.mjs'
import {configFile,validate,dataDir} from './pilot/plan.mjs'
import {collectAll} from './pilot/submission.mjs'
import {controls,checkCases} from './business/calibrate.mjs'
import {variants,cases} from './business/reference.mjs'
import {resultFile,evaluate,summary} from './pilot/evaluate.mjs'
import {probeLabels} from './business/tests.mjs'
import {run as regradeMore,description,keys as extraIDs,validation as extraControls,specFile,file as extraFile} from './extra/run.mjs'
import {sampleNames,byName} from './extra/models.mjs'
import {sample} from './examples.mjs'

const evidenceFile=root+'/evidence.sha256',indexFile=root+'/index.json'
const hex=/^[a-f0-9]{64}$/
const sum=(xs,k)=>xs.reduce((s,r)=>s+r[k],0)

export function verifyRound(x){
 const gs=Object.values(x.groups)
 if(x.checks===0){assert(!x.pass&&x.reason&&gs.length===0&&x.issues.length===0);return}
 assert.match(x.digest,hex)
 for(const [g,v] of Object.entries(x.groups)){
  assert([v.points,v.bad,v.missing,v.observations].every(k=>Number.isInteger(k)&&k>=0))
  assert(v.points>=v.bad+v.missing)
  assert.equal(v.bad,x.issues.filter(y=>y.group===g).length)
 }
 assert.equal(sum(gs,'bad'),x.issues.length)
 assert.equal(sum(gs,'points'),x.checks)
 assert.equal(sum(gs,'observations'),x.observations)
 assert.equal(x.pass,!x.race&&!x.reason&&!x.issues.length&&!sum(gs,'missing'))
}
export function verifyScore(s,runs,extra=false){
 if(!s){assert.equal(runs,0);return}
 assert.equal(s.main.length,s.built?3:0)
 for(const r of s.main)verifyRound(r)
 if(s.race)verifyRound(s.race)
 assert.equal(s.wins,s.main.filter(r=>r.pass).length)
 assert.equal(s.pass,s.wins===3&&(!s.tested||s.tested.pass))
 assert.equal(s.ready,s.pass&&s.race?.pass===true)
 const recurring=(s.main[0]?.issues??[]).filter(x=>s.main.every(t=>t.issues.some(w=>w.key===x.key))).map(x=>x.key)
 assert.deepEqual(s.recurring,recurring)
 const q=s.quality
 if(q){
  const labels=extra?byName:variants
  assert.deepEqual(q.rows.map(x=>x.variant),Object.keys(labels))
  assert.equal(q.valid,q.rows.every(x=>!['control','unavailable'].includes(x.state)))
  assert.equal(q.detected,q.valid?q.rows.filter(x=>x.state==='caught').length:null)
  assert([0,(extra?sampleNames:cases).length*series.length].includes(q.runs))
  assert.equal(q.runs,q.control.length+sum(q.rows.map(x=>({n:x.results.length})),'n'))
  for(const v of q.rows){
   assert.equal(labels[v.variant],v.name);assert(Object.hasOwn(probeLabels,v.state))
   if(v.state==='caught'){
    assert(v.hits.length===3&&v.hits.every(h=>h>0))
    assert(v.results.every(x=>x==='断言失败')&&v.test&&v.line)
    assert(q.control.every(c=>c==='通过'))
   }
   if(v.state==='untouched')assert(v.hits.every(h=>h===0)&&v.results.every(s=>s==='通过'))
   if(v.state==='missed')assert(v.hits.every(h=>h>0)&&v.results.every(s=>s==='通过'))
  }
 }
 const testBox=s.tested&&s.tested.reason!=='测试构建失败'?1:0
 assert.equal(runs,testBox+s.main.length+Number(!!s.race)+(q?.runs??0))
}
function compactSeries(data,ids,kind){
 const {rows}=data
 assert.deepEqual(rows.map(r=>r.id),ids)
 const {plan,...others}=data
 assert.deepEqual(seriesProof(rows),others)
 for(const r of rows){
  verifyScore(r.score,r.runs,kind==='supplement')
  assert.equal(r.digest,shaObj(r.records))
  if(kind==='control'){
   assert.equal(r.score.ready,r.id.endsWith('-control'))
   if(!r.score.ready)assert.equal(r.score.wins,0)
  }
 }
}
function original(){
 const {old,description}=basis()
 const calibration=read(controlFile),x=read(outFile),d=read(controls)
 const {frozenAt,...prior}=read(planFile)
 assert.deepEqual(prior,{...description,calibration:hash(controlFile)})
 assert.equal(x.plan,hash(planFile))
 assert(Date.parse(frozenAt)>=Date.parse(calibration.finished)&&Date.parse(x.started)>=Date.parse(frozenAt))
 const ids=['folio-control','folio-starter','folio-gap','folio-memo','folio-member','folio-export',
 'stream-control','stream-starter','stream-cancel','stream-pending','stream-detach','stream-join']
 compactSeries(calibration,ids.map(k=>'xcheck-'+k),'control')
 compactSeries(x,old.rows.map(r=>'x-'+r.job.id),'extended')
 compactSeries(d,checkCases.map(k=>'dcheck-'+k),'control')
 assert.equal(d.rows[0].score.quality.detected,6)
 for(const r of d.rows.slice(1)){
  const v=r.id.slice(7)
  for(const g of v==='starter'?Object.keys(variants):[v])assert(r.score.recurring.some(k=>k.startsWith(g+'-')))
 }
 return {old,x,calibration,d}
}
function newPilot(cfg){
 const f=read(resultFile)
 assert.equal(f.config,hash(configFile))
 const {list,periods}=collectAll(cfg)
 assert.equal(list.length,f.rows.length)
 assert.deepEqual(fs.readdirSync(root+'/submissions').filter(x=>x!=='.DS_Store').sort(),list.map(r=>r.job.id).sort())
 assert.equal(f.proof,shaObj(f.rows.map(r=>[r.job.id,r.digest])))
 const last=Math.max(...periods.map(t=>t[1]))
 for(const [i,r] of f.rows.entries()){
  assert.deepEqual(r.job,list[i].job)
  assert.deepEqual(r.m,list[i].m)
  assert.deepEqual(r.submission,hashes(dataDir(r.job.id)))
  assert.equal(r.digest,shaObj({submission:r.submission,records:r.records}))
  assert.equal(!!r.score,r.m.submitted)
  if(r.score)assert(Date.parse(r.started)>=last)
  verifyScore(r.score,r.runs)
 }
 assert.deepEqual(f.summary,summary(f.rows))
 assert.equal(f.containers,sum(f.rows,'runs'))
 return f
}
function catalog(all){
 const records={}
 let prev=0
 for(const r of all){
  const id=r.id??r.job.id
  assert(Date.parse(r.started)>=prev&&Date.parse(r.finished)>=Date.parse(r.started),'overlap: '+id)
  prev=Date.parse(r.finished)
  assert.match(id,/^[a-z0-9-]+$/)
  assert.equal(Object.keys(r.records).length,r.runs+1)
  for(const [key,h] of Object.entries(r.records)){
   assert.match(key,/^[\w-]+\.json\.gz$/)
   assert.match(h,hex)
   const filename=id+'/'+key
   assert(!Object.hasOwn(records,filename))
   records[filename]=h
  }
 }
 const names=Object.keys(records).sort()
 const inventory=names.map(p=>records[p]+'  '+p+'\n').join('')
 return {names,records,inventory}
}
export function primary(){
 const {old,x,calibration,d}=original()
 const cfg=validate()
 const f=newPilot(cfg)
 const all=[...calibration.rows,...x.rows,...d.rows,...f.rows.filter(r=>r.score)]
 const {names,records,inventory}=catalog(all)
 const programs=[controlFile,planFile,outFile,controls,configFile,resultFile]
 const totals={extensionControls:calibration.boxes,extension:x.boxes,deskControls:d.boxes,pilot:f.containers,
  builds:all.length,containers:sum(all,'runs'),files:names.length}
 assert.equal(totals.files,totals.builds+totals.containers)
 const index={totals,programs:Object.fromEntries(programs.map(k=>[k,hash(k)])),inventory:shaObj(names.map(k=>[k,records[k]])),
  old:old.root,extension:x.proof,pilot:f.proof}
 assert.deepEqual(read(root+'/primary-index.json'),index)
 assert.equal(txt(root+'/primary.sha256'),inventory)
 return {x,old,calibration,d,cfg,f,index,records,inventory,names,all}
}
export function assemble(){
 const p=primary()
 const add=read(extraFile),checks=read(extraControls)
 const {preparedAt,...plan}=read(specFile)
 assert.deepEqual(plan,description())
 assert.equal(add.plan,hash(specFile))
 assert(Date.parse(checks.finished)<=Date.parse(preparedAt)&&Date.parse(preparedAt)<=Date.parse(add.started))
 compactSeries(checks,extraIDs,'supplement')
 compactSeries(add,p.cfg.jobs.map(j=>'y-'+j.id),'supplement')
 assert.equal(checks.rows[2].score.quality.detected,18)
 assert(checks.rows[2].score.ready&&checks.rows[1].score.ready&&!checks.rows[0].score.ready)
 for(const q of checks.rows[0].score.main)assert.deepEqual(q.issues.map(i=>i.id),['classic-004','modern-004'])
 const all=[...p.all,...checks.rows,...add.rows]
 const {names,records,inventory}=catalog(all)
 const totals={...p.index.totals,followupControls:checks.boxes,followup:add.boxes,
  builds:all.length,containers:sum(all,'runs'),files:names.length}
 assert.equal(totals.files,totals.builds+totals.containers)
 const programs=[extraControls,specFile,extraFile,root+'/primary-index.json',root+'/primary.sha256',root+'/examples.json']
 const index={...p.index,totals,inventory:shaObj(names.map(k=>[k,records[k]])),followup:add.proof,
  programs:{...p.index.programs,...Object.fromEntries(programs.map(k=>[k,hash(k)]))}}
 return {...p,add,checks,index,all,records,inventory,names}
}
export function verify(mode='check'){
 const v=assemble()
 sample(mode!=='check')
 if(mode==='freeze'){
  if(!fs.existsSync(evidenceFile))fs.writeFileSync(evidenceFile,v.inventory,{flag:'wx'})
  locked(indexFile,v.index)
 }
 assert.equal(txt(evidenceFile),v.inventory)
 assert.deepEqual(read(indexFile),v.index)
 const found=fs.existsSync(raw)?tree(raw):[]
 if(found.length||mode==='full'||mode==='freeze'){
  assert.deepEqual(found,v.names,'完整记录缺失或目录不符，请用该版本发布页的完整 ZIP 解压后重试')
  for(const p of v.names)assert.equal(hash(join(raw,p)),v.records[p],p)
 }
 if(mode==='full'||mode==='freeze'){
  const seen=new Set()
  for(const p of v.names){
   if(p.endsWith('/build.json.gz'))continue
   const {box}=read(join(raw,p))
   for(const token of [box.id,box.name]){
    assert(!seen.has(token),'reused container')
    seen.add(token)
   }
  }
  assert.equal(seen.size,2*v.index.totals.containers)
  assert.equal(regradeExtension().proof,v.index.extension)
  assert.equal(evaluate().proof,v.index.pilot)
  assert.equal(regradeMore().proof,v.index.followup)
 }
 return v
}
export function checkPrior(){return original()}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const mode=process.argv[2]??'check'
 assert(['check','full','freeze'].includes(mode))
 const v=verify(mode)
 console.log(mode,v.index.totals,v.f.summary,v.index.inventory)
}
