import assert from 'node:assert/strict'
import {cases,limits,sha} from '../lib.mjs'
import {folioPlan,folioLabels,gradeFolio} from './folio.mjs'
import {streamPlan,streamLabels,gradeStream} from './stream.mjs'
import {publicStatus,gradeTests} from './tests.mjs'
import {checkRun} from './box.mjs'

export const plan=(t,k,race=false)=>t==='folio'?folioPlan(k):streamPlan(k,race)
export const groupNames={folio:folioLabels,stream:streamLabels}
export function inspectBusiness(task,run,build,k,kind='main'){
 const suite=plan(task,k,kind==='race')
 const clean=checkRun(run,build.image,kind,suite.input)
 const race=kind==='race'&&/WARNING: DATA RACE/.test(run.stderr)
 const fault=reason=>({pass:false,race,reason,issues:[],groups:{},checks:0,n:0})
 if(!clean||race)return fault(race?'检测到数据竞争':run.oom?'内存耗尽':run.error==='ETIMEDOUT'?'运行超时':run.error??'进程退出 '+run.exit)
 let records
 try{records=(task==='folio'?gradeFolio:gradeStream)(JSON.parse(run.stdout),suite)}catch{return fault('观测不完整')}
 const issues=[],groups={}
 for(const c of records){
  assert(groupNames[task][c.group])
  const g=groups[c.group]??={total:0,failed:0}
  g.total++
  if(c.errors.length){
   g.failed++
   // The long timeline has a different number of neutral writes in each round.
   const key=task==='folio'?c.group+'#'+g.total:c.id
   issues.push({id:c.id,key,group:c.group,why:c.errors})
  }
 }
 return {pass:!issues.length,race,reason:null,issues,groups,checks:records.length,n:records.reduce((s,c)=>s+c.n,0),digest:sha(JSON.stringify(records))}
}
export function assess(task,files,ev){
 const b=ev.build,self=publicStatus(task,b,ev.test)
 const main=ev.main.map((run,k)=>inspectBusiness(task,run,b.main,k+1))
 assert.equal(main.length,b.main.image?limits.repeats:0)
 const race=ev.race?inspectBusiness(task,ev.race,b.race,1,'race'):null
 const quality=gradeTests(task,b.probe,ev.probe,files)
 const wins=main.filter(m=>m.pass).length
 const common=main.length?main[0].issues.filter(x=>main.every(m=>m.issues.some(o=>o.key===x.key))):[]
 const primary=!!b.main.image&&self.pass&&wins===limits.repeats
 return {self,built:!!b.main.image,vet:b.vet.exit===0,main,wins,primary,recurring:common.map(x=>x.key),
  race,quality,ready:primary&&race?.pass===true}
}
