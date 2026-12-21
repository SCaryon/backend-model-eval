import assert from 'node:assert/strict'
import {join}from 'node:path'
import {read,hash}from '../runner/lib.mjs'
import {checked}from '../runner/grade.mjs'
export const cap=x=>x.charAt(0).toUpperCase()+x.slice(1)
export const label=p=>cap(p.family)+' '+(p.effort==='xhigh'?'XHigh':cap(p.effort))
export const seconds=x=>x==null?'—':x.toFixed(1)
export const verdict=b=>b===null?'缺失':b?'通过':'返工'
export const names={im3:'多端已读',im4:'聊天室历史',ord3:'预约冲突',ord4:'离线补报',exp3:'同名翻页',exp4:'分页备份'}
export const explain={
 'protected-file':'改动了不允许提交的文件','missing-file':'删除原文件','unsupported-build':'构建或测试越界','too-many-files':'超出文件上限',
 'oversize':'源文件超过 1 MiB','invalid-tree':'非常规文件','unstable-file':'快照期间文件变化','no-new-test':'未新增回归测试','no-implementation':'未交付实现',
 'exam-compile':'独立构建失败','self-compile':'含自测构建失败','history-incomplete':'旧功能回归未全部通过','business-incomplete':'业务断言未全部通过',
 'self-failed':'带自测验收失败','exam-failed':'独立验收失败',race:'数据竞态',resource:'超出执行预算',infrastructure:'工具或额度异常',
 incomplete:'未完成开发',rerouted:'型号或会话变化',timeout:'开发超时','no-stable-test':'目标包无稳定新增测试',business:'业务验收',self:'新增测试',history:'旧功能回归'
}
export const why=x=>x.issues.map(q=>{
 const [reason,...detail]=q.split('/')
 return [explain[reason]||reason,...detail].join('/')
}).join('，')||'所有代码检查通过'
const median=a=>{
 const s=a.filter(Number.isFinite).sort((x,y)=>x-y)
 return s.length?(s[Math.floor((s.length-1)/2)]+s[Math.floor(s.length/2)])/2:null
}
export function summary(rows,models,tasks){
 assert.equal(rows.length,models.length*tasks.length)
 return models.map(p=>{
  const cells=tasks.map(task=>{
   const candidates=rows.filter(x=>x.model===p.model&&x.task===task)
   assert.equal(candidates.length,1,p.model+'/'+task)
   return candidates[0]
  })
  const real=cells.filter(x=>x.delivered!==null)
  const total=field=>real.length&&real.every(x=>Number.isFinite(x[field]))?real.reduce((n,x)=>n+x[field],0):null
  return {...p,label:label(p),count:real.length,passed:real.filter(x=>x.delivered).length,clean:real.filter(x=>x.clean).length,
   residue:real.filter(x=>x.residue).length,missing:cells.length-real.length,fast:median(real.map(r=>r.seconds)),totalSeconds:total('seconds'),
   reproduced:real.filter(x=>x.regression==='reproduced').length,
   transplanted:real.filter(x=>['reproduced','not-reproduced'].includes(x.regression)).length,
   output:total('output'),input:total('input'),thinking:total('thinking'),cells}
 })
}
export function pair(a,b){
 const counts={both:[],gain:[],loss:[],neither:[],missing:[]},time=[]
 for(const x of a.cells){
  const y=b.cells.find(r=>r.task===x.task)
  assert(y)
  const k=x.delivered==null||y.delivered==null?'missing':x.delivered?y.delivered?'both':'loss':y.delivered?'gain':'neither'
  counts[k].push(x.task)
  if(k!=='missing')time.push(y.seconds-x.seconds)
 }
 const n=a.cells.length-counts.missing.length
 return {a:a.label,b:b.label,n,delta:n?counts.gain.length-counts.loss.length:null,...counts,waitDelta:median(time)}
}
export function dataset(path){
 const plan=read(join(path,'plan.json')),matrix=checked(path)
 const rows=matrix.map(({m,v})=>({
  ...m.job,slot:m.job.id,anonymous:m.anonymous,identity:m.identity,observed:m.observed.join('|'),errors:m.failures,
  status:v.status,delivered:v.delivered,issues:v.issues,detail:why(v),artifacts:v.artifacts,clean:v.clean,residue:Object.keys(v.artifacts).length>0,
  newTests:v.tests.length,regression:v.regression,seconds:m.elapsedMS/1000,input:m.usage?.input_tokens??null,output:m.usage?.output_tokens??null,
  thinking:m.usage?.thinking_tokens??null,cache:m.usage?.cache_read_tokens??null,digest:v.digest
 }))
 const profiles=summary(rows,plan.models,plan.tasks),pairs=[]
 for(const [i,a]of profiles.entries())for(const b of profiles.slice(i+1)){
  if(a.family===b.family||a.effort===b.effort)pairs.push(pair(a,b))
 }
 return {version:plan.version,cli:plan.engine,tasks:plan.tasks,labels:names,rows,profiles,pairs,
  all:rows.length,passed:rows.filter(r=>r.delivered).length,missing:rows.filter(r=>r.delivered===null).length,
  verified:rows.filter(r=>r.identity==='matched').length,
  began:matrix.map(({m})=>m.startedAt).sort()[0],ended:matrix.map(({m})=>m.endedAt).sort().at(-1),
  config:hash(join(path,'plan.json')),ledger:hash(join(path,'anonymous.json'))}
}
export function csv(table){
 const cols=table[0].length
 return '\uFEFF'+table.map(row=>{
  assert.equal(row.length,cols,'invalid width')
  return row.map(value=>{
   const s=String(value??'')
   return '"'+(typeof value==='string'&&/^[=+\-@\t\r]/.test(s)?"'":'')+s.replaceAll('"','""')+'"'
  }).join(',')
 }).join('\r\n')+'\r\n'
}
