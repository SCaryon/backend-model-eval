// Keep an auditable, small decision record even without the raw container logs.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join} from 'node:path'
import {read,write,sha,hash,home,tree,hashes,tasks,variants,limits,version} from './lib.mjs'
import {configFile,validate,dataDir} from './plan.mjs'
import {review} from './gate.mjs'
import {submission,gateFile,decisionFile,finalAudit,validateDecision} from './audit.mjs'
import {probeLabels} from './judge/tests.mjs'
import {checkControls} from './calibrate.mjs'

export const compact=home+'/observations.json',indexPath=home+'/evidence.sha256'
export const rawFolder=home+'/evidence'
const indexOf=result=>result.rows.flatMap(({job})=>
 Object.entries(result.evidenceHashes[job.id].evidence).map(([name,digest])=>digest+'  '+job.id+'/'+name+'\n')).join('')
const snapshot=result=>({version,config:hash(configFile),pilot:hash(gateFile),decision:hash(decisionFile),root:result.root,
 boxes:result.boxes,finishedAt:result.finishedAt,rows:result.rows.map(({job,digest,score,runs})=>({id:job.id,digest,runs,score}))})

export function freeze(){
 const result=finalAudit()
 const records=snapshot(result),index=indexOf(result)
 if(!fs.existsSync(indexPath))fs.writeFileSync(indexPath,index,{flag:'wx'})
 assert.equal(fs.readFileSync(indexPath,'utf8'),index)
 if(!fs.existsSync(compact))write(compact,records)
 assert.deepEqual(read(compact),records)
 return result
}

export function validateScore(task,score,submitted,runs,files){
 assert.equal(!!score,submitted)
 if(!score){assert.equal(runs,0);return}
 const {quality:q,race,self,main,wins}=score
 assert.equal(main.length,score.built?limits.repeats:0)
 for(const trial of [...main,race].filter(Boolean)){
  assert.equal(trial.pass,!trial.reason&&!trial.race&&!trial.issues.length&&trial.checks>0)
  assert.equal(trial.checks,Object.values(trial.groups).reduce((p,g)=>p+g.total,0))
  assert.equal(trial.issues.length,Object.values(trial.groups).reduce((p,g)=>p+g.failed,0))
  for(const issue of trial.issues)assert(issue.why.length&&trial.groups[issue.group]?.failed>0)
 }
 assert.equal(wins,main.filter(m=>m.pass).length)
 assert.deepEqual(score.recurring,(main[0]?.issues??[]).filter(x=>main.every(m=>m.issues.some(o=>o.key===x.key))).map(x=>x.key))
 assert.equal(score.primary,score.built&&self.pass&&wins===limits.repeats)
 assert.equal(score.ready,score.primary&&race?.pass===true)
 if(self.pass)assert(self.old&&self.added.length>0&&!self.reason)
 assert.deepEqual(q.rows.map(r=>r.variant),Object.keys(variants[task]))
 assert.equal(q.valid,q.rows.every(r=>!['unavailable','control'].includes(r.state)))
 if(q.valid)assert.deepEqual(q.control,['通过','通过','通过'])
 for(const row of q.rows){
  assert(Object.hasOwn(probeLabels,row.state))
  assert.equal(row.name,variants[task][row.variant])
  if(row.state==='caught'){
   assert(row.test&&row.line)
   assert(row.hits.length===3&&row.hits.every(n=>n>0))
   assert.deepEqual(row.results,['断言失败','断言失败','断言失败'])
   const [name,k]=row.line.split(':')
   assert(files[name]&&String(files[name]).split('\n')[Number(k)-1]?.trim(),'invalid assertion location '+row.line)
  }
  if(['missed','untouched'].includes(row.state)){
   assert.deepEqual(row.results,['通过','通过','通过'])
   assert(row.hits.every(n=>row.state==='missed'?n>0:n===0))
  }
 }
 assert.equal(q.detected,q.valid?q.rows.filter(x=>x.state==='caught').length:null)
 assert.equal(q.runs,q.control.length+q.rows.reduce((s,r)=>s+r.results.length,0))
 assert.equal(runs,q.runs+main.length+Number(!!race)+Number(self.reason!=='测试构建失败'))
}

function parseIndex(){
 const all={},raw=fs.readFileSync(indexPath,'utf8')
 for(const line of raw.split('\n').filter(Boolean)){
  const match=line.match(/^([a-f0-9]{64})  ([a-z0-9-]+)\/([a-z0-9-]+\.json\.gz)$/)
  assert(match,'invalid evidence inventory')
  const [,digest,id,name]=match
  const entry=all[id]??={}
  assert(!Object.hasOwn(entry,name))
  entry[name]=digest
 }
 return all
}

export function light(){
 const cfg=validate(),gate=read(gateFile),decision=read(decisionFile),controls=checkControls()
 const approved=validateDecision(gate,decision)
 const jobs=cfg.jobs.filter(j=>j.phase==='pilot'||approved.includes(j.task))
 const records=read(compact),index=parseIndex(),seen=new Set(),evidenceHashes={}
 assert.equal(records.version,version)
 assert.equal(records.config,hash(configFile))
 assert.equal(gate.config,records.config)
 assert.equal(records.pilot,hash(gateFile))
 assert.equal(records.decision,hash(decisionFile))
 assert.deepEqual(records.rows.map(r=>r.id),jobs.map(j=>j.id))
 const rows=jobs.map((job,i)=>{
  const {m,changes}=submission(job,cfg,seen)
  const {score,digest,runs}=records.rows[i]
  validateScore(job.task,score,m.submitted,runs,changes)
  const evidence=index[job.id]??{}
  assert.equal(Object.keys(evidence).length,runs+Number(m.submitted))
  assert.equal(m.submitted,Object.hasOwn(evidence,'build.json.gz'))
  const record={submission:hashes(dataDir(job.id)),evidence}
  evidenceHashes[job.id]=record
  assert.equal(sha(JSON.stringify(record)),digest)
  if(job.phase==='remaining')assert(Date.parse(m.startedAt)>=Date.parse(decision.reviewedAt))
  return {job,m,score,digest,runs}
 })
 assert.deepEqual(Object.keys(index).sort(),rows.filter(r=>r.m.submitted).map(r=>r.job.id).sort())
 assert.equal(sha(JSON.stringify(evidenceHashes)),records.root)
 assert.equal(rows.reduce((s,r)=>s+r.runs,0),records.boxes)
 const trial=rows.filter(r=>r.job.phase==='pilot')
 assert.deepEqual(trial.map(r=>r.job.id),gate.assignments)
 assert.deepEqual(review(trial),gate.breakdown)
 assert.equal(sha(JSON.stringify(Object.fromEntries(trial.map(r=>[r.job.id,evidenceHashes[r.job.id]])))),gate.root)
 assert.equal(trial.reduce((s,r)=>s+r.runs,0),gate.boxes)
 return {cfg,controls,gate,decision,rows,evidenceHashes,root:records.root,boxes:records.boxes,finishedAt:records.finishedAt}
}

export function verifyResults(full=false){
 const summary=light()
 if(!fs.existsSync(rawFolder)){
  assert(!full,'本目录只有轻量记录。请在 v1.4.0 完整发布包内执行 full。')
  return {summary,complete:false}
 }
 const listed=Object.keys(summary.evidenceHashes).flatMap(k=>Object.keys(summary.evidenceHashes[k].evidence).map(n=>k+'/'+n)).sort()
 assert.deepEqual(tree(rawFolder),listed,'partial or unexpected evidence')
 const result=finalAudit()
 assert.equal(indexOf(result),fs.readFileSync(indexPath,'utf8'))
 assert.deepEqual(snapshot(result),read(compact))
 assert.deepEqual(result,summary)
 return {summary,complete:true}
}
