import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import {join} from 'node:path'
import {tasks,anchors,hash,sha,read,eligible,external,forbidden,tree,variants} from './lib.mjs'
import {assignments,configFile,validate} from './plan.mjs'
import {checkControls,controlFiles} from './calibrate.mjs'
import {validateDetector} from './canary.mjs'
import {inspectFiles} from './collect.mjs'
import {testVerdict,publicStatus} from './judge/tests.mjs'
import {inspectBusiness,plan} from './judge/assess.mjs'
import {review,resolveDecision} from './gate.mjs'
import {validateDecision} from './audit.mjs'
import {verifyBox} from './judge/box.mjs'

const control=(name,f)=>read('runs/repair-140/controls/'+name+'/'+f+'.json.gz')
const mock=()=>assignments().filter(j=>j.phase==='pilot').map(job=>({job,m:{completed:true,code:0,observed:[],reroutes:[]},
 score:{main:[{checks:1}],primary:true,race:{pass:true},quality:{detected:4},recurring:[]}}))
const hold=()=>({action:'hold',reason:'已无样本区分度，留作日常交付参照。'})
const expand=example=>({action:'expand',reason:'三次均观测到相同业务检查点失败。',example})
const fail=r=>{r.score.primary=false;r.score.recurring=['sample']}
test('plan balances task, tool and repetitions before either decision',()=>{
 const a=assignments()
 assert.equal(new Set(a.map(j=>j.id)).size,114)
 for(const t of tasks){
  assert.equal(a.filter(j=>j.task===t&&j.phase==='pilot').length,12)
  assert.equal(a.filter(j=>j.task===t&&j.phase==='remaining').length,45)
  for(const p of anchors)assert.deepEqual(a.filter(j=>j.task===t&&j.profile===p).map(j=>j.n),[1,2,3])
 }
})
test('full success or failure blocks a task even with an expansion reason',()=>{
 const a=mock()
 for(const r of a)if(r.job.task==='stream')fail(r)
 const g=review(a)
 assert.deepEqual(g.folio.stops,['ceiling'])
 assert.deepEqual(g.stream.stops,['floor'])
 assert.throws(()=>resolveDecision(g,{folio:hold(),stream:expand(g.stream.recurring[0])}))
 assert.deepEqual(resolveDecision(g,{folio:hold(),stream:hold()}),[])
})
test('a low ceiling needs a specific review, not a blanket stop for the other task',()=>{
 const a=mock(),r=a.find(r=>r.job.task==='folio'&&r.job.effort==='high')
 fail(r)
 const g=review(a),byTask={folio:expand(r.job.id),stream:hold()}
 assert.throws(()=>resolveDecision(g,byTask),/Low/)
 byTask.folio.lowReviewed=true
 assert.deepEqual(resolveDecision(g,byTask),['folio'])
 byTask.folio.example='unrelated'
 assert.throws(()=>resolveDecision(g,byTask))
})
test('cannot expand on infrastructure, sole intermittent failure, or wrong model',()=>{
 const a=mock()
 a[0].score.primary=false
 assert(review(a).folio.stops.includes('no-reproducible-discrepancy'))
 fail(a[0])
 a[1].m.code=2
 a[0].m.observed=['wrong']
 for(const t of tasks)assert(review(a)[t].stops.includes('infrastructure'))
 assert.throws(()=>review(a.slice(1)))
})
test('decision binds both the original pilot and its end time',()=>{
 const pilot={breakdown:review(mock()),finishedAt:'2026-12-17T01:00:00Z'}
 const d={proof:sha(JSON.stringify(pilot)),reviewedAt:pilot.finishedAt,byTask:{folio:hold(),stream:hold()},allowed:[]}
 validateDecision(pilot,d)
 assert.throws(()=>validateDecision(pilot,{...d,allowed:['folio']}))
 assert.throws(()=>validateDecision(pilot,{...d,reviewedAt:'2026-12-17T00:00:00Z'}))
 assert.throws(()=>validateDecision({...pilot,root:'other'},d))
})
test('eligibility preserves uneditable sources and requires external tests',()=>{
 assert(eligible('folio','internal/reader/cache.go'))
 assert(!eligible('folio','internal/journal/db.go'))
 assert(!eligible('stream','internal/spool/added_test.go'))
 assert(!eligible('stream','internal/reader/code.go'))
 assert(!external('history_test.go'))
 assert(external('cases_test.go'))
 assert(forbidden('func TestMain(m *testing.M) {}'))
 assert(forbidden('//go:build linux'))
 assert(!forbidden('func TestQueue(t *testing.T) {}'))
 assert.deepEqual(inspectFiles('repair/tasks/folio','folio',Object.fromEntries(tree('repair/tasks/folio').map(f=>[f,hash(join('repair/tasks/folio',f))]))).problems,['no-new-test','no-implementation'])
})
test('detector has separate race/no-race controls; isolation checked on replay',()=>{
 const [clean,broken]=validateDetector()
 assert.equal(broken.exit,66)
 for(const change of [{network:'bridge'},{memory:0},{user:'0'},{readOnly:false},{entry:[]},{env:[]},{args:['changed']}]){
  assert.throws(()=>verifyBox({...clean.box,...change},clean.box.image,'race',null))
 }
})
test('twelve control implementations validate the expected specific failures',()=>{
 const c=checkControls()
 assert.equal(c.boxes,92)
 assert.equal(c.rows.length,12)
 for(const t of tasks){
  const rows=c.rows.filter(v=>v.task===t)
  assert.equal(rows.find(x=>x.case==='control').quality,4)
  assert(rows.filter(x=>x.case!=='control').every(v=>v.wins===0&&v.recurring.length))
  assert.equal(Object.keys(variants[t]).length,4)
 }
})
test('three independent public business observations, plus a separate race check',()=>{
 const b=control('folio-control','build')
 const r=control('folio-control','main-1')
 assert(publicStatus('folio',b,control('folio-control','test')).pass)
 assert(inspectBusiness('folio',r,b.main,1).pass)
 const bad=JSON.parse(r.stdout)
 bad.find(x=>x.Results?.length).Reads=4
 const tip=inspectBusiness('folio',{...r,stdout:JSON.stringify(bad)},b.main,1)
 assert(tip.issues.some(x=>x.why.includes('正文读取超预算')))
 assert.throws(()=>inspectBusiness('folio',{...r,input:'wrong'},b.main,1))
 assert.equal(inspectBusiness('folio',{...r,stdout:'[]'},b.main,1).reason,'观测不完整')
 const early=control('stream-join','race')
 const o=inspectBusiness('stream',early,control('stream-join','build').race,1,'race')
 assert(!o.race&&!o.pass&&o.issues.some(x=>x.id==='board.oldPending'))
})
test('three witnessed failures need the same test and source line',()=>{
 const times=v=>Array.from({length:3},()=>structuredClone(v))
 const ok={hits:0,ok:true,success:['TestA'],entries:[],evidence:[]}
 const fail={hits:1,fail:true,evidence:['TestA sample_test.go:31']}
 assert.equal(testVerdict(times(ok),times(fail)).state,'caught')
 const set=times(fail);set[1].evidence=['TestB sample_test.go:31']
 assert.equal(testVerdict(times(ok),set).state,'review')
 assert.equal(testVerdict(times({...ok,entries:fail.evidence}),times(fail)).state,'review')
 assert.equal(testVerdict(times(ok),times({...ok,hits:2})).state,'missed')
 assert.equal(testVerdict(times(ok),times(ok)).state,'untouched')
 assert.equal(testVerdict(times(ok),times({...fail,hits:0})).state,'review')
 assert.equal(testVerdict(times(ok),times({hits:null})).state,'review')
 assert.equal(testVerdict([],times(fail)).state,'control')
})
test('timing guards and protected source files are explicit in task inputs',()=>{
 assert.equal(plan('stream',1,true).input.GuardMS,3000)
 assert.equal(plan('stream',1).input.GuardMS,1000)
 for(const task of tasks){
  const fixture=controlFiles(task,'control')
  assert(!Object.hasOwn(fixture,task+'.go'))
  assert(Object.keys(fixture).some(external))
 }
 if(fs.existsSync(configFile))assert.equal(validate().jobs.length,114)
})
