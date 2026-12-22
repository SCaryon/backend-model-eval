import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join} from 'node:path'
import {tag,official,root,base,txt,hash,shaObj,oldTag,routes,tree} from '../common.mjs'
import {changes,median,label,raceText,dec} from '../../repair/report/data.mjs'
import {external} from '../../repair/lib.mjs'
import {configFile,dataDir,chosen} from '../pilot/plan.mjs'
import {eligible} from '../pilot/lib.mjs'
import {groups} from '../business/tape.mjs'
import {variants,reference} from '../business/reference.mjs'
import {probeLabels} from '../business/tests.mjs'
import {suites} from '../extend/run.mjs'
import {follow,more} from '../extra/models.mjs'
export {follow,more}
export const moreNames={replay:'重投回执',rollback:'失败回滚',anchor:'历史基线',oldticket:'整理后重投',transient:'短暂入选',reentry:'移出再入',
 horizon:'分页上界',remaining:'剩余计数',duplicate:'旧端重复',upgrade:'换发游标',preview:'提前显示',discard:'放弃暂存'}
export {changes,median,label,raceText,dec,groups,variants,probeLabels}
export const assets=official+'/releases/download/'+tag
export const release=official+'/releases/tag/'+tag
export const link=official+'/blob/'+tag+'/'
export const sourceLink=(id,file,line)=>link+dataDir(id)+'/files/'+file+'.txt'+(line?'#L'+line:'')
export const caseNames=Object.keys(variants)
export const labels={batch:'同批过期',history:'重开复活',delta:'移除位置',page:'同批跨页',bridge:'旧端续传',terminal:'尾页重送'}
export const names={...groups,...suites.folio.groups,...suites.stream.groups}
export const choice=id=>chosen.find(p=>p.id===id)
export const level=e=>e==='high'?'High':'Low'
export const yes=v=>v==null?'未测':v?'通过':'未通过'
export const count=(a,f)=>a.filter(f).length
export const sum=(a,k)=>a.reduce((s,x)=>s+(x[k]??0),0)
const ratio=(a,b)=>Number.isFinite(a)&&b>0?a/b:null
export function diffs(id,paths,include=true){
 return paths.map(path=>{
  const origin=join(base('desk'),path)
  const a=fs.existsSync(origin)?txt(origin):''
  const b=txt(join(dataDir(id),'files',path+'.txt'))
  return {path,test:external(path),...changes(a,b,include)}
 })
}
export function rounds(x){
 return x.map(r=>({pass:r.pass,issues:r.issues,points:r.checks,n:r.observations,reason:r.reason,race:r.race}))
}
function seriesGroups(data,labels){
 return Object.entries(labels).map(([key,name])=>{
  const obs=(data?.main??[]).map(r=>r.groups[key])
  const trials=obs.map(v=>!v||v.missing>0?null:v.bad===0)
  return {key,name,trials,stable:trials.length===3&&trials.every(t=>t===true),errors:obs.map(r=>r?.bad??null),
   checks:sum(obs.filter(Boolean),'points'),n:sum(obs.filter(Boolean),'observations'),race:data?.race?.groups[key]?.bad??null}
 })
}
function row({job,m,score:s,runs,digest},extra){
 const p=choice(job.profile),files=diffs(job.id,m.changed,false)
 const impl=files.filter(f=>!f.test),tests=files.filter(f=>f.test)
 const initial=s?.quality,diagnostic=extra.score
 assert.equal(extra.id,'y-'+job.id)
 const corrected=diagnostic.quality
 const rows=corrected.rows.slice(0,6),near=corrected.rows.slice(6)
 const q={...corrected,rows,detected:corrected.valid?count(rows,x=>x.state==='caught'):null}
 const cursors=['classic','modern'].map(key=>{
  const pass=t=>!!t?.groups[key]&&!t.groups[key].bad&&!t.groups[key].missing
  const trials=diagnostic.main.map(pass)
  return {key,trials,race:pass(diagnostic.race),ok:trials.length===3&&trials.every(Boolean)&&pass(diagnostic.race)}
 })
 const problem=!m.submitted?(m.problems.join('、')||(m.timedOut?'开发超时':'工具未完成')):
  !s.built?'业务构建失败':!s.tested.pass?s.tested.reason:s.wins<3?s.main.find(r=>!r.pass)?.reason??'普通验收不符':!s.race?.pass?raceText(s.race):null
 return {id:job.id,profile:p.id,n:job.n,name:p.name,label:label(p),model:p.model,effort:level(p.effort),tool:p.tool,
  observed:m.observed,cli:m.cli,start:m.startedAt,end:m.finishedAt,seconds:m.elapsedMS/1000,events:m.events,
  toolErrors:m.failures,usage:m.usage??{},output:m.usage?.output_tokens??null,files,
  added:sum(impl,'add'),deleted:sum(impl,'del'),lines:sum(impl,'add')+sum(impl,'del'),tests:sum(tests,'add'),
  submitted:m.submitted,built:s?.built??null,vet:s?.vet??null,self:s?.tested?.pass??null,addedTests:s?.tested?.added??[],
  primary:s?.pass??null,ready:s?.ready??null,wins:s?.wins??null,race:raceText(s?.race),racePass:s?.race?.pass??null,
  problem,rounds:rounds(s?.main??[]),raceIssues:s?.race?.issues??[],recurring:s?.recurring??[],groups:seriesGroups(s,groups),
  valid:q.valid,caught:q.detected,all:q.detected===caseNames.length,
  both:!!s?.ready&&q.detected===caseNames.length,diagnoses:rows,controls:q.control,probes:initial?.runs??0,
  initial,near,nearCount:q.valid?count(near,v=>v.state==='caught'):null,cursors,clean:diagnostic.ready,
  followup:{id:extra.id,digest:extra.digest,recurring:diagnostic.recurring,issues:diagnostic.main.map(r=>r.issues),runs:extra.runs},
  source:shaObj(m.frozen),digest,runs}
}
function stats(rows){
 const n=key=>count(rows,r=>r[key])
 const mx=key=>median(rows.map(r=>r[key]))
 const times=rows.map(r=>r.seconds)
 return {n:rows.length,ids:rows.map(r=>r.id),submitted:n('submitted'),built:n('built'),self:n('self'),vet:n('vet'),primary:n('primary'),
  race:n('racePass'),ready:n('ready'),valid:n('valid'),all:n('all'),both:n('both'),caught:sum(rows,'caught'),
  clean:n('clean'),classic:count(rows,r=>r.cursors[0].ok),modern:count(rows,r=>r.cursors[1].ok),
  near:sum(rows,'nearCount'),neighborN:rows.flatMap(r=>r.near).length,initial:count(rows,r=>r.initial.valid),
  firstCount:rows.reduce((a,r)=>a+(r.initial.detected??0),0),
  alarms:count(rows,r=>r.race==='数据竞争'),judged:rows.flatMap(r=>r.diagnoses).length,
  observed:count(rows,r=>r.observed.length>0),usageN:count(rows,r=>Number.isFinite(r.output)),
  runs:sum(rows,'runs'),probes:sum(rows,'probes'),seconds:mx('seconds'),min:Math.min(...times),max:Math.max(...times),
  lines:mx('lines'),tests:mx('tests'),output:mx('output'),ordinary:sum(rows.flatMap(r=>r.rounds),'n')}
}
const index=p=>chosen.findIndex(q=>q.id===p)
function extend(v){
 const rows=v.x.rows.map((r,i)=>{
  const {job,m,score:before}=v.old.rows[i],s=r.score,p=choice(job.profile)
  assert.equal(r.id,'x-'+job.id)
  return {id:job.id,record:r.id,n:job.n,label:label(p),task:r.task,name:routes[r.task],profile:p.id,source:shaObj(m.frozen),
   old:before.ready,ready:s.ready,race:raceText(s.race),racePass:s.race?.pass??null,primary:s.pass,rounds:rounds(s.main),
   wins:s.wins,runs:r.runs,checks:sum(s.main,'checks'),nobs:sum(s.main,'observations'),raceN:s.race?.observations??0,
   groups:seriesGroups(s,suites[r.task].groups),digest:r.digest}
 }).sort((a,b)=>a.task.localeCompare(b.task)||index(a.profile)-index(b.profile)||a.n-b.n)
 const tasks=['folio','stream'].map(task=>{
  const list=rows.filter(r=>r.task===task)
  const n=key=>count(list,r=>r[key])
  return {task,name:routes[task],old:n('old'),ready:n('ready'),primary:n('primary'),race:n('racePass'),
   total:list.length,nobs:sum(list,'nobs'),checks:sum(list,'checks'),raceN:sum(list,'raceN'),runs:sum(list,'runs')}
 })
 return {rows,tasks,ready:sum(tasks,'ready'),old:sum(tasks,'old'),total:rows.length,proof:v.x.proof}
}
export function project(){
 const production=tree(base('desk')).filter(f=>f.endsWith('.go')&&!f.endsWith('_test.go'))
 const files=production.map(path=>({path,lines:txt(join(base('desk'),path)).trimEnd().split('\n').length}))
 const editable=files.filter(f=>eligible('desk',f.path)),referenceFiles=files.filter(f=>Object.hasOwn(reference(),f.path))
 return {editable:sum(editable,'lines'),editableFiles:editable.length,referenceFiles:referenceFiles.length,reference:sum(referenceFiles,'lines'),paths:referenceFiles}
}
export function dataset(v){
 const rows=v.f.rows.map((r,i)=>row(r,v.add.rows[i])).sort((a,b)=>index(a.profile)-index(b.profile)||a.n-b.n)
 const profiles=chosen.map(p=>{
  const arr=rows.filter(r=>r.profile===p.id)
  assert.deepEqual(arr.map(x=>x.n),[1,2,3])
  return {...p,label:label(p),effort:level(p.effort),...stats(arr)}
 })
 const pairs=[0,2].map(i=>{
  const low=profiles[i],high=profiles[i+1]
  assert.equal(low.name,high.name)
  return {name:low.name,low,high,seconds:ratio(high.seconds,low.seconds),output:ratio(high.output,low.output),
   diff:high.ready-low.ready,testDiff:high.caught-low.caught}
 })
 const diagnoses=rows.flatMap(r=>r.diagnoses.map(x=>({...x,id:r.id})))
 const counts=Object.fromEntries(Object.keys(probeLabels).map(k=>[k,count(diagnoses,v=>v.state===k)]))
 const neighbor=rows.flatMap(r=>r.near.map(v=>({...v,id:r.id})))
 const nearCounts=Object.fromEntries(Object.keys(probeLabels).map(k=>[k,count(neighbor,v=>v.state===k)]))
 const nearby=follow.map(key=>{
  const list=neighbor.filter(v=>v.variant===key)
  return {key,name:more[key][1],topic:more[key][0],label:moreNames[key],
   totals:profiles.map(p=>count(list,v=>p.ids.includes(v.id)&&v.state==='caught')),
   ...Object.fromEntries(Object.keys(probeLabels).map(k=>[k,count(list,v=>v.state===k)]))}
 })
 const matrix=caseNames.map(key=>{
  const list=diagnoses.filter(v=>v.variant===key)
  return {key,name:variants[key],complete:count(rows,r=>r.groups.find(g=>g.key===key).stable),total:list.length,
   ...Object.fromEntries(Object.keys(probeLabels).map(k=>[k,count(list,v=>v.state===k)]))}
 })
 const ctrl=[...v.calibration.rows,...v.d.rows,...v.checks.rows].map(r=>({id:r.id,task:routes[r.task],bad:r.score.main.map(q=>q.issues.length),
  proper:r.id.endsWith('-control')||['ycheck-positive','ycheck-corrected'].includes(r.id),ready:r.score.ready,race:raceText(r.score.race),recurring:r.score.recurring,
  runs:r.runs,digest:r.digest}))
 const total=stats(rows)
 assert.equal(total.ready,v.f.summary.ready)
 assert.equal(total.caught,counts.caught)
 assert.equal(total.near,nearCounts.caught)
 assert.equal(total.runs,v.index.totals.pilot)
 const projectInfo={...v.cfg.size,...project()}
 const date=new Date(Date.parse(rows.map(r=>r.end).sort().at(-1))+8*3600000).toISOString().slice(0,10)
 return {tag,date,project:projectInfo,cli:v.cfg.cli,totals:v.index.totals,oldTag,release,
  rows,profiles,pairs,diagnoses,counts,matrix,ctrl,total,x:extend(v),signal:v.f.summary.signal,nearby,nearCounts,neighbor,follow,followup:v.add.proof,
  proof:v.f.proof,config:hash(configFile),inventory:v.index.inventory,proofOld:v.index.old}
}
