import {Script} from './tape.mjs'
import {streams} from './stream.mjs'
import {performance} from './perf.mjs'
import {groups} from './catalog.mjs'
import {grade as standard} from '../../workshop/business/grade.mjs'
import {self} from '../../lab/business/tests.mjs'
import {transfer} from './transfer.mjs'
import {inspectLoad,measure} from './load.mjs'
import {isDeepStrictEqual as same} from 'node:util'
export function plan(t,n,race=false){
 const script=new Script(t,n)
 if(t==='stream')streams(script,race)
 else if(t==='perf')performance(script)
 else throw Error(t)
 return script.build(race)
}
function grade(out,p){
 const rows=standard(out,p)
 rows.forEach((row,i)=>{
  if(row.missing||out[i].Error)return
  const op=p.input.Ops[i],want=p.facts[i].data,got=out[i].Data
  if(op.Action==='measure'){
   const value=inspectLoad(got,want)
   row.errors=value.error?[value.error]:[]
  }
  if(op.Action==='decode'){
   if(same(want,got))row.errors=[]
   else if(!row.errors.length)row.errors=['交接记录原文或字段与预期不符']
  }
 })
 return rows
}
export const suite=t=>({groups:groups(t),grade,self,plan:(n,race)=>plan(t,n,race),measure,transfer:(...args)=>transfer(t,...args)})
