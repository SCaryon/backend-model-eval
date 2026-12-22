import {isDeepStrictEqual as eq} from 'node:util'
import assert from 'node:assert/strict'
export const streamLabels={registration:'订阅兼容性',fifo:'租户顺序与旁路',single:'单工人停用',pool:'并行停用与换代',board:'全局退出',churn:'并发反复开关'}
const stats=(Accepted,Started,Active,Queued,Succeeded=0,Failed=0,Canceled=0)=>({Accepted,Started,Active,Queued,Succeeded,Failed,Canceled})
export function streamPlan(repeat=1,race=false){
 const input={Repeat:repeat,GuardMS:race?3000:1000}
 const expected={}
 const set=(group,values)=>{for(const [k,v] of Object.entries(values))expected[group+'.'+k]=v}
 set('registration',{invalid:'input',handler:'input',duplicate:'taken',missing:'unknown',invalidMessage:'input',rejected:'canceled',
  stats:stats(0,0,0,0),stop:'ok',join:'ok',close:'ok',again:'ok'})
 set('fifo',{first:true,bypass:['ok','ok'],duplicate:2,middle:stats(5,3,1,2,2),early:'canceled',
  receipts:['ok','renderer','ok'],again:'renderer',end:'ok',stats:stats(5,5,0,0,4,1),survives:true,content:true,order:['A','B','C'],peak:1,close:'ok'})
 for(const [name,n] of [['single',1],['pool',2+repeat%3]]){
  set(name,{started:n,capacity:'deadline',initial:stats(n+1,n,n,1),interrupted:'canceled',admission:'stopped',cancel:n,
   pending:'stopped',resolved:true,waiting:n,draining:stats(n+1,n,n,0,0,0,1),notdone:false,vacant:'unknown',
   replace:'ok',first:'ok',receipts:Array(n).fill('stopped'),joined:6,done:true,count:n,stats:stats(n+1,n,0,0,0,0,n+1),
   old:'ok',second:'ok',fresh:stats(2,2,0,0,2),exit:'ok'})
 }
 set('board',{retiring:'canceled',begin:'canceled',broadcast:3,send:'closed',open:'closed',partial:['ok','ok'],
  partialReceipts:['stopped','stopped'],oldPending:'deadline',still:false,complete:'ok',settled:true,final:'stopped',repeated:'ok'})
 const cycles=8+repeat
 set('churn',{success:16*cycles,stopped:10*cycles,stats:cycles,residual:6})
 return {input,expected}
}
export function gradeStream(out,{expected}){
 assert(Array.isArray(out)&&out.length>0,'missing lifecycle observations')
 const facts=new Map(out.map(r=>[r.Key,r.Value]))
 assert.equal(facts.size,out.length,'repeated observation')
 const checks=[]
 for(const [id,want] of Object.entries(expected)){
  const v=facts.get(id)
  const ok=id==='churn.residual'?Number.isInteger(v)&&v<=want:eq(want,v)
  const problem=facts.has(id)?JSON.stringify(v):'缺少观测'
  checks.push({id,group:id.split('.')[0],n:1,errors:ok?[]:[problem+'，预期 '+JSON.stringify(want)]})
 }
 return checks
}
