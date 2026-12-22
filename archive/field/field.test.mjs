import assert from 'node:assert/strict'
import test from 'node:test'
import {cpSync,mkdtempSync,writeFileSync,appendFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {assignments,verifyControls} from './plan.mjs'
import {inspectFiles,metaEvent} from './collect.mjs'
import {anchors,profiles,hashes,taskDir,tasks,limits} from './lib.mjs'
import {script,gradeWorks} from './judge/works.mjs'
import {functional,loads,gradeRelay} from './judge/relay.mjs'
import {verifyBox} from './judge/box.mjs'
import {targets,reportRun,assess} from './judge/inspect.mjs'
import {loadData} from './judge/run.mjs'
const datum=name=>loadData('runs/field-controls/'+name,name.split('-')[0])
test('only four anchors in the pilot, three independent developments per task and profile',()=>{
 const jobs=assignments()
 assert.equal(jobs.length,114)
 assert.equal(jobs.filter(j=>j.phase==='remaining').length,90)
 for(const p of profiles)for(const task of tasks){
  const subset=jobs.filter(j=>j.profile===p.id&&j.task===task)
  assert.deepEqual(subset.map(j=>j.n),[1,2,3])
  assert(subset.every(j=>j.model===p.model&&(j.phase==='pilot')===anchors.includes(p.id)))
 }
})
test('frozen reference, omissions, held-out regressions, isolated serial baselines',()=>verifyControls())
test('a 400 on a legal request is functional, actual invisible contents are L0',()=>{
 assert.equal(script().checks.length,217)
 const a=JSON.parse(datum('works-reference').main.stdout)
 a[0].Code=400
 assert.equal(gradeWorks(a).L0,true)
 assert.equal(gradeWorks(a).L1,false)
 const b=JSON.parse(a[0].Body)
 b.items.push({id:'w031'})
 a[0].Body=JSON.stringify(b)
 assert.equal(gradeWorks(a).L0,false)
})
test('prior cursor missing and release after restart remain distinguishable',()=>{
 const x=JSON.parse(datum('works-reference').main.stdout)
 const y=JSON.parse(x[0].Body)
 y.next=''
 x[0].Body=JSON.stringify(y)
 assert(gradeWorks(x).groups['旧接口'].failures.some(x=>x.note==='前页缺少游标'))
})
test('nonexistent order, repeated successful delivery, retry and cancellation faults are not interchangeable',()=>{
 const d=datum('relay-reference')
 const calls=JSON.parse(d.main.stdout)
 assert.equal(functional().length,8)
 assert.deepEqual(loads().map(p=>new Set(p.Input.map(x=>JSON.stringify(x.Job))).size),[120,134,158])
 const falseCount=structuredClone(calls)
 falseCount.Traces[1].Report.Delivered++
 const g=gradeRelay(falseCount)
 assert.equal(g.L0,true)
 assert.equal(g.L1,false)
 const duplicate=structuredClone(calls)
 const commands=duplicate.Traces[1].Calls
 const copy=structuredClone(commands.find(x=>x.Status===204))
 copy.Start=commands.at(-1).End+1
 copy.End=copy.Start+100
 commands.push(copy)
 assert.equal(gradeRelay(duplicate).L0,false)
 const tooSoon=structuredClone(calls)
 const cs=tooSoon.Traces[3].Calls
 cs[1].Start=cs[0].End+100
 assert.equal(gradeRelay(tooSoon).L2,false)
 const wrong=structuredClone(calls)
 wrong.Traces[5].Error=''
 assert.equal(gradeRelay(wrong).L2,false)
 const changed=structuredClone(calls)
 changed.Traces[3].Calls[0].Status=204
 assert.throws(()=>gradeRelay(changed),/downstream replay/)
})
test('separate status for lack of evidence and measured errors, no false L0 from OOM',()=>{
 const d=datum('relay-reference')
 assert.equal(reportRun('relay',{...d.main,oom:true},d.build).L0,null)
 assert.equal(assess('relay',d).wins,5)
 assert.throws(()=>assess('relay',{...d,rounds:d.rounds.slice(1)}))
 const measure=JSON.parse(d.rounds[0].stdout)
 assert.equal(gradeRelay(measure,{...targets,healthyMS:1}).L3,false)
 assert.equal(gradeRelay(measure,{...targets,amplification:1}).L3,false)
 assert.equal(gradeRelay(measure,{...targets,recoveryMS:1}).L3,false)
})
test('the box evidence must describe the exact isolated execution',()=>{
 const d=datum('relay-reference'),b=d.main.box
 for(const [key,bad] of Object.entries({readOnly:false,privileged:true,network:'bridge',extraCaps:1,mounts:2,cpu:2e9,memory:1,pids:1,nnp:false,ports:1})){
  assert.throws(()=>verifyBox({...b,[key]:bad},d.build.app.image))
 }
})
test('new implementation and tests are copied as data, modified history is not accepted',t=>{
 const root=mkdtempSync(join(tmpdir(),'field-rehearsal-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const files=hashes(taskDir('relay'))
 cpSync(taskDir('relay'),root,{recursive:true})
 appendFileSync(join(root,'relay/run.go'),'\n')
 writeFileSync(join(root,'relay/new_test.go'),'package relay\n')
 const got=inspectFiles(root,'relay',files)
 assert.deepEqual(got.problems,[])
 assert.equal(got.changed.length,2)
 appendFileSync(join(root,'relay/history_test.go'),'\n')
 assert(inspectFiles(root,'relay',files).problems.includes('protected-file'))
})
test('event metadata never needs a command, a message body, or provider session ID',()=>{
 const m={completed:false,tools:{},reroutes:[],failures:[],observed:[]}
 const item={type:'command_execution',command:'go test ./... sensitive',exit_code:0}
 const event=metaEvent({type:'item.completed',thread_id:'sensitive',item},10,m)
 assert(event.goTest)
 metaEvent({event:'result',result:{status:'SUCCESS',usage:{input_tokens:30,raw:'sensitive'}}},20,m)
 assert(m.completed)
 assert(!JSON.stringify({event,m}).includes('sensitive'))
})
