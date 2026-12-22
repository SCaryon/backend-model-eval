import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {source,tasks,variants,external,anchors} from '../lib.mjs'
import {dataDir} from '../plan.mjs'
import {light,validateScore} from '../results.mjs'
import {changes,sources,median,dataset} from './data.mjs'
import {contrast,stories} from './insights.mjs'
import {tables} from './csv.mjs'
import {markdown} from './notes.mjs'
import {web} from './web.mjs'
import {replay} from './replay.mjs'
import {plan} from '../judge/assess.mjs'

const result=light()
const d=dataset(result)
const csv=tables(d)

test('median retains genuine zeroes and ignores missing values',()=>{
 assert.equal(median([9,1,0,5,null,undefined,NaN]),3)
 assert.equal(median([undefined,null]),null)
 assert.equal(median([0,1,0]),0)
})
test('LCS handles repeated lines, insertion, removal and empty files',()=>{
 const a=changes('a\nb\na\n','b\na\nb\n',true)
 assert.equal(a.add,1)
 assert.equal(a.del,1)
 assert.deepEqual(changes('','new'),{add:1,del:0})
 assert.deepEqual(changes('x\n',''),{add:0,del:1})
 assert.deepEqual(changes('',''),{add:0,del:0})
 assert.deepEqual(changes('\n','\n'),{add:0,del:0})
})
test('displayed diffs reconstruct both sides on all shipped files',()=>{
 const lines=x=>x?x.replace(/\n$/,'').split('\n'):[]
 for(const r of d.rows){
  const all=sources(r.id,r.task,r.files,true)
  for(const f of all){
   const x=f.rows.filter(([a])=>a)
   const y=f.rows.filter(([,b])=>b)
   assert(x.every(([a],i)=>a===i+1)&&y.every(([,b],i)=>b===i+1))
   const before='repair/tasks/'+r.task+'/'+f.path
   assert.deepEqual(x.map(v=>v[2]),fs.existsSync(before)?lines(source(r.task,f.path)):[])
   assert.deepEqual(y.map(v=>v[2]),lines(fs.readFileSync(dataDir(r.id)+'/files/'+f.path+'.txt','utf8')))
   assert.equal(f.add,f.rows.filter(v=>!v[0]).length)
   assert.equal(f.del,f.rows.filter(v=>!v[1]).length)
   assert.equal(f.test,external(f.path))
  }
 }
})
test('pilot is counted exactly once per task and all stopped combinations are absent',()=>{
 assert.equal(d.total.n,24+45*d.decision.allowed.length)
 assert.equal(new Set(d.rows.map(r=>r.id)).size,d.total.n)
 assert.equal(d.anchorsOnly.low.n,12)
 assert.equal(d.anchorsOnly.high.n,12)
 for(const k of tasks){
  const p=d.byTask[k]
  const pilot=d.rows.filter(r=>r.task===k&&anchors.includes(r.profile))
  assert.equal(p.pilot.n,12)
  assert.equal(p.pilot.primary,p.gate.passed)
  assert.equal(p.pilot.primary,pilot.filter(r=>r.primary).length)
  assert.equal(p.total.n,p.run.action==='expand'?57:12)
  assert.equal(p.profiles,p.run.action==='expand'?19:4)
  assert.equal(p.total.n,p.extended.n+p.pilot.n)
  assert(p.checks.every(g=>g.failed<=g.measured&&g.all<=g.failed))
 }
 for(const g of d.groups)assert.equal(g.n,3)
 assert.equal(d.direct.length,4)
 assert.equal(d.pairs.length,15*d.decision.allowed.length)
 for(const r of [...d.direct,...d.pairs]){
  const a=d.groups.find(g=>g.task===r.task&&g.profile===r.before)
  const b=d.groups.find(g=>g.task===r.task&&g.profile===r.after)
  assert.equal(a.name,b.name)
  assert.equal(r.time,b.median/a.median)
  if(a.valid<3||b.valid<3)assert.equal(r.quality,null)
  else assert.equal(r.quality,b.allFour-a.allFour)
 }
})
test('a changed pass, test location, transfer count or recurring issue fails arithmetic verification',()=>{
 const sample=result.rows.find(r=>r.score?.quality.rows.some(v=>v.state==='caught'))
 assert(sample)
 const files=Object.fromEntries(sample.m.changed.map(k=>[k,fs.readFileSync(dataDir(sample.job.id)+'/files/'+k+'.txt')]))
 for(const mutate of [
  s=>{s.primary=!s.primary},s=>{s.quality.rows.find(v=>v.state==='caught').line='bad_test.go:999'},
  s=>{s.quality.runs++},s=>{s.recurring.push('missing')}
 ]){
  const s=structuredClone(sample.score)
  mutate(s)
  assert.throws(()=>validateScore(sample.job.task,s,true,sample.runs,files))
 }
})
test('regression states are disjoint, invalid controls never inflate the denominator',()=>{
 for(const task of tasks){
  const p=d.byTask[task],c=contrast(d,task)
  assert.equal(c.z+c.y,p.total.valid)
  assert.equal(c.both,p.total.overlap)
  assert.deepEqual(p.detail.map(v=>v.key),Object.keys(variants[task]))
  for(const v of p.detail){
   assert.equal(v.caught+v.missed+v.untouched+v.review,p.total.valid)
   assert.equal(p.total.valid+v.missing+v.control+v.unavailable,p.total.n)
  }
  for(const a of stories(d)[task].samples){
   const r=d.rows.find(r=>r.id===a.id)
   assert(r.task===task&&r.valid)
   if(a.line)assert(a.assertion&&a.hits.every(n=>n>0)&&a.results.every(x=>x==='断言失败'))
  }
 }
})
test('the dashboard references real first-round observations and flags changed outcomes',()=>{
 const scenes=replay(d)
 for(const key of tasks){
  const ids=plan(key,1).expected
  const points=key==='folio'?ids.map(v=>v.id):Object.keys(ids)
  assert.equal(scenes[key].length,5)
  for(const x of scenes[key]){
   assert(points.includes(x.id))
   assert(x.n<=d.byTask[key].total.n&&x.ok<=x.n)
  }
  assert(scenes[key].some(x=>x.before!==x.after))
  assert(scenes[key].some(x=>x.before===x.after))
 }
 assert.equal(scenes.folio.find(r=>r.id==='F010').after,'码头 · 总数 3')
 assert.equal(scenes.stream.find(r=>r.id==='pool.second').before,'没有票据')
})
test('the same CSV data and all source links are embedded in a self-contained report',()=>{
 const md=markdown(d),html=web(d,csv)
 const json=html.match(/<script type="application\/json" id="payload">([^<]*)<\/script>/)
 assert(json)
 const embedded=JSON.parse(json[1])
 assert.deepEqual(embedded.csv,csv)
 assert(!/<script[^>]+src=|<link[^>]+stylesheet/.test(html))
 assert.equal(embedded.d.total.n,d.rows.length)
 assert.equal(html.match(/class="page"/g).length,7)
 assert.equal(Object.keys(csv).length,5)
 assert.equal(Object.keys(embedded.diffs).length,d.rows.length)
 for(const [k,s] of Object.entries(csv)){
  assert(s.startsWith('\ufeff')&&s.endsWith('\r\n'))
  assert(md.includes(']('+k+')'))
 }
 for(const r of d.rows){
  assert(md.includes('<a id="'+r.id+'"></a>'))
  assert.deepEqual(embedded.diffs[r.id].map(f=>f.path),r.files)
  for(const v of r.variants.filter(x=>x.line)){
   const [name,n]=v.line.split(':')
   assert(md.includes('/'+r.id+'/files/'+name+'.txt#L'+n+')'))
  }
 }
})
