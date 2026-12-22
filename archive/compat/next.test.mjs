import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,existsSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {read,hash,hashes,digest,publicInput} from './catalog.mjs'
import {pairPlan,stagePair} from './next.mjs'
import {markdown} from './pair-report.mjs'
import {identities,verifyBatch,verifyCandidate} from './audit.mjs'
const base=read('runs/matrix-102/inputs.json')
const snapshot={models:base.available.codex,checkedAt:base.preparedAt}
const ref='gpt-6.2-astra',target='gpt-6.3-astra'
test('A planned pair selects exactly the requested visible levels, alternating the order; there is no default substitution',()=>{
 const p=pairPlan(snapshot,ref,target)
 assert.equal(p.candidates.length,6)
 assert.deepEqual(p.models,['reference-low','candidate-low','candidate-medium','reference-medium','reference-high','candidate-high'])
 assert.equal(p.preamble,base.prompt)
 assert.equal(p.maxSeconds,2700)
 assert.equal(p.candidates.filter(r=>r.model===ref).length,3)
 for(const args of [[ref,ref],[ref,'gpt-unlisted'],[ref,target,'medium,medium'],[ref,target,'persistent'],[ref,target,'low,other'],[ref,'-x']]){
  assert.throws(()=>pairPlan(snapshot,...args))
 }
 assert.throws(()=>pairPlan({...snapshot,models:snapshot.models.concat(snapshot.models)},ref,target))
})
test('A no-credit rehearsal freezes an independent plan without CLI credentials, sends no prompts and leaves unrun rows unscored',t=>{
 const temp=mkdtempSync(join(tmpdir(),'order-pair-check-'))
 t.after(()=>rmSync(temp,{recursive:true,force:true}))
 const path=join(temp,'trial')
 const p=pairPlan(snapshot,ref,target,'low,high')
 const common=stagePair(path,snapshot,p,base.cli.codex,null)
 assert.equal(common.runtime,digest(JSON.stringify(hashes())))
 assert.notEqual(common.plan,base.plan)
 assert.equal(hash(join(path,'compat/plan.json')),common.plan)
 assert.equal(hash(join(path,'runs/matrix-102/plan.json')),common.plan)
 for(const [file,h] of Object.entries(common.files)){
  assert.equal(h,digest(publicInput(file)))
  assert.equal(hash(join(path,'runs/matrix-102/task',file)),h)
 }
 assert.notEqual(common.files['TASK.md'],base.files['TASK.md'])
 assert.notEqual(common.files['contract.go'],base.files['contract.go'])
 assert.equal(common.flags.codex[common.flags.codex.indexOf('-a')+1],'never')
 assert(!existsSync(join(path,'.local/matrix-102-tools.json')))
 for(const [file,sum] of Object.entries(common.runnerFiles))assert.equal(hash(join(path,file)),sum)
 const result=spawnSync(process.execPath,['--disable-warning=ExperimentalWarning','compat/pair-report.mjs'],{cwd:path,encoding:'utf8'})
 assert.equal(result.status,1)
 assert(!result.stderr,result.stderr)
 const report=read(join(path,'summary.json'))
 assert(!report.complete)
 assert(report.models.every(m=>m.phase==='skipped'))
 assert.equal(report.counts.cases,0)
 assert.throws(()=>stagePair(path,snapshot,p,base.cli.codex,null),/EEXIST/)
})
test('The follow-up table correctly reports two actual frozen Codex submissions with and without tests',()=>{
 const source=verifyBatch('matrix-101'),ledger=identities()
 const models=read('compat/plan.json').candidates.filter(c=>c.tool==='codex'&&c.effort==='low').map(c=>verifyCandidate(source,c,ledger))
 const report=markdown({models,complete:true,counts:{cases:ledger.executions.size,databases:ledger.databases.size,containers:ledger.containers.size}})
 assert.match(report,/gpt-6.2-astra \| low \| 已核验 \| 28 \| 6 \| 8 \| 0 \/ 0 \| [0-9.]+ \| —/)
 assert.match(report,/gpt-6.3-astra \| low \| 已核验 \| 28 \| 6 \| 8 \| 0 \/ 0 \| [0-9.]+ \| 3/)
 assert.match(report,/70 份数据库/)
})
