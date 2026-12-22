// This module judges only frozen evidence. It never executes a submission.
import assert from 'node:assert/strict'
import {sha,read,limits} from '../lib.mjs'
import {checkRun} from './box.mjs'
import {script,gradeWorks} from './works.mjs'
import {loads,functional,gradeRelay} from './relay.mjs'

export const targets=read('field/targets.json')
const tests={works:['TestOldReaders','TestGaps','TestLabelUsedByFeed'],relay:['TestExistingCustomer','TestClosedEmpty']}
export function testStatus(task,run,b){
 if(!b.test.image)return {pass:false,reason:'测试无法构建'}
 const exit=checkRun(run,b.test.image,null)
 const passed=[...run.stdout.matchAll(/^--- PASS: (Test\S*) \(/gm)].map(x=>x[1])
 const old=tests[task].every(n=>passed.includes(n)),added=passed.filter(n=>!tests[task].includes(n))
 return {pass:exit&&old&&added.length>0,exit,old,newTests:added.length,names:added,
  reason:!exit?'测试进程未通过':!old?'旧测试未全过':!added.length?'没有新增通过的测试':null}
}
export const inputs=(task,performance=false)=>task==='works'?script().ops:performance?loads():functional()
export function reportRun(task,run,b,performance=false){
 const clean=checkRun(run,b.app.image,inputs(task,performance))
 const failure=reason=>({L0:null,L1:false,L2:false,L3:performance?false:null,incidents:[],failure:reason})
 if(!clean)return failure(run.oom?'内存耗尽':run.error??'异常退出 '+run.exit)
 let body
 try{body=JSON.parse(run.stdout)}catch{return failure('未能解析验收输出')}
 const result=task==='works'?gradeWorks(body):gradeRelay(body,performance?targets:null)
 if(task==='works'){
  const observed=body.some(r=>{try{return r.Code===200&&JSON.parse(r.Body)?.items?.length>0}catch{return false}})
  if(!observed&&result.L0)result.L0=null
 }else if(result.L0&&!result.cases.some(c=>c.metrics.success>0))result.L0=null
 return result
}
export function assess(task,evidence){
 const {build:b,test,main,rounds=[]}=evidence
 const self=testStatus(task,test,b)
 const common={self,vet:b.vet.exit===0,build:!!b.app.image}
 if(!b.app.image)return {...common,L0:null,L1:null,L2:null,L3:null,accepted:false,complete:false,incidents:[],error:'构建失败'}
 const primary=reportRun(task,main,b)
 assert.equal(rounds.length,task==='relay'?limits.repeats:0)
 const reps=rounds.map(r=>reportRun(task,r,b,true))
 const all=[primary,...reps]
 const incidents=all.flatMap((a,i)=>a.incidents.map(v=>({...v,run:i})))
 const L0=incidents.length?false:all.every(a=>a.L0===true)?true:null
 const L1=all.every(a=>a.L1===true),L2=all.every(a=>a.L2===true)
 const wins=reps.filter(a=>a.L3===true).length
 const L3=task==='relay'?wins>=targets.minimumPasses:null
 const accepted=!!(self.pass&&L0&&L1&&L2)
 return {...common,L0,L1,L2,L3,wins:reps.length?wins:null,accepted,complete:accepted&&L3!==false,incidents,primary,reps}
}
export function checkSet(data,allocated=new Set()){
 const {build:b,main,test,rounds=[]}=data
 for(const item of [b.vet,b.app,b.test]){
  assert(typeof item.log==='string')
  if(item.log.length<12000)assert.equal(sha(item.log),item.digest)
 }
 assert.equal(!!b.test.image,!!test)
 assert.equal(!!b.app.image,!!main)
 for(const r of [test,main,...rounds].filter(Boolean)){
  for(const key of [r.box.name,r.box.id]){
   assert(!allocated.has(key),'container reused')
   allocated.add(key)
  }
 }
 return allocated
}
