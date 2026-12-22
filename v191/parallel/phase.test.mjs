import {test}from 'node:test'
import assert from 'node:assert/strict'
import {phase}from './grade.mjs'
import {aggregate}from './data.mjs'
import {files}from './build.mjs'
const limits=[{limit:3,starts:'01'},{limit:6,starts:'03'},{limit:9,starts:'05'}]
test('tasks spanning a schedule change do not affect within-stage speed',()=>{
 assert.equal(phase(limits,{startedAt:'02',endedAt:'03'}),'3→6')
 assert.equal(phase(limits,{startedAt:'01',endedAt:'06'}),'3→9')
 assert.equal(phase(limits,{startedAt:'05',endedAt:'06'}),'9')
})
test('all eligible scores are paired, only like-for-like times are compared',()=>{
 const tasks=['a','b','c','d']
 const models=[{family:'foo',effort:'low',model:'foo-low'},{family:'foo',effort:'high',model:'foo-high'}]
 const rows=tasks.flatMap((task,i)=>models.map((m,j)=>({
  ...m,task,issues:[],errors:[],artifacts:{},delivered:i===1?j===1:true,clean:true,
  phase:(j?['9','3','3→6','9']:['3','6','3→6','9'])[i],seconds:10+i+j
 })))
 const d=aggregate({tasks,models,version:'test'},limits,rows,{})
 assert.equal(d.pairs[0].delta,1)
 assert.equal(d.pairs[0].waitDelta,null)
 assert.deepEqual(Object.values(d.pairs[0].waitByStage).map(x=>x.n),[0,0,1])
 assert.equal(d.pairs[0].waitByStage['9'].seconds,1)
 assert.equal(d.profiles[0].waits['3→6'].n,1)
 assert(files(d)['index.html'].includes('p.stageText'))
})
