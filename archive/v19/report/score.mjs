import assert from 'node:assert/strict'
import {tasks,catalog,ids} from '../catalog.mjs'
export const contrasts=[
 ['同档换代 · High',2,3],['同档换代 · Medium',0,1],
 ['同代升档 · 6.2',0,2],['同代升档 · 6.3',1,3],
 ['旧 High 与新 Medium',2,1]
]
export function label(id){
 assert(ids.includes(id))
 return (id.startsWith('astra62')?'6.2 ':'6.3 ')+(id.endsWith('high')?'High':'Medium')
}
export function pair(samples,[name,from,to]){
 const left=ids[from],right=ids[to]
 const pairs=tasks.map(task=>{
  const take=id=>{
   const group=samples.filter(x=>x.profile===id&&x.task===task)
   assert.equal(group.length,1,id+' '+task)
   assert([true,false,null].includes(group[0].delivered))
   return group[0]
  }
  const a=take(left),b=take(right)
  const category=a.delivered===null||b.delivered===null?'missing':a.delivered?b.delivered?'both':'lost':b.delivered?'gain':'neither'
  return {task,a,b,category}
 })
 const buckets={}
 for(const kind of ['both','gain','lost','neither','missing'])buckets[kind]=pairs.filter(v=>v.category===kind).map(x=>x.task)
 const n=tasks.length-buckets.missing.length
 const a=buckets.both.length+buckets.lost.length,b=buckets.both.length+buckets.gain.length
 return {name,left,right,pairs,buckets,n,a,b,delta:n?b-a:null}
}
export const median=values=>{
 const a=values.filter(Number.isFinite).sort((a,b)=>a-b)
 if(!a.length)return null
 return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2
}
export const fmt=(v,n=0)=>v===null||v===undefined?'缺失':Number(v).toFixed(n)
export const delta=v=>v===null?'无配对':v>0?'+'+v:String(v)
export const title=task=>catalog[task][0]+' '+catalog[task][1]
export const mark=v=>v===null?'缺失':v?'通过':'返工'
export const rates=s=>s.filter(x=>x.delivered===true).length+'/'+s.filter(x=>x.delivered!==null).length
export const byTier=(s,tier)=>rates(s.filter(x=>x.task.endsWith(tier)))
export const backLabel={reproduced:'触发失败','not-reproduced':'旧版仍过',incompatible:'编译不兼容',inconclusive:'无法归因',untested:'未执行'}
export const typeLabel={both:'都通过',gain:'仅后者通过',lost:'仅前者通过',neither:'都返工',missing:'配对缺失'}
export function compare(s){
 assert.equal(s.length,24)
 return contrasts.map(c=>pair(s,c))
}
export function totals(s){
 return ids.map(profile=>{
  const list=s.filter(x=>x.profile===profile)
  const sum=key=>list.every(x=>Number.isFinite(x[key]))?list.reduce((a,x)=>a+x[key],0):null
  return {profile,all:rates(list),l3:byTier(list,'3'),l4:byTier(list,'4'),
   miss:list.filter(x=>x.delivered===null).length,seconds:median(list.map(x=>x.seconds)),total:sum('seconds'),
   input:sum('input'),output:sum('output'),reasoning:sum('reasoning'),cached:sum('cached'),
   reproduced:list.filter(x=>x.backtest==='reproduced').length,comparable:list.filter(x=>['reproduced','not-reproduced'].includes(x.backtest)).length}
 })
}
