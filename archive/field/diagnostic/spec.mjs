// Exploratory test-only diagnostics, kept outside the frozen benchmark.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {sha,hash,hashes,read,limits,taskDir} from '../lib.mjs'
import {control} from '../control/source.mjs'
import {checkRun} from '../judge/box.mjs'
import {submission} from '../audit.mjs'
import {configFile} from '../plan.mjs'
export const folder='runs/field-diagnostics'
export const specification=folder+'/protocol.json'
export const own='field/diagnostic'
export const fixtures=['ref-works','ref-relay']
export const names={
 works:{invalid:'错误类型被接受',union:'多类型只留第一类',facets:'统计误随筛选缩小',cursor:'筛选后丢失下一页'},
 relay:{collision:'跨商户同号漏投',reject:'拒绝计入成功',retry:'忽略下游等待时间',cancel:'取消错误被吞掉'}}
export const omitted={works:['TestOldReaders','TestGaps','TestLabelUsedByFeed'],relay:['TestExistingCustomer','TestClosedEmpty']}
export const repeats=3
export const variants=t=>['control',...Object.keys(names[t])]
export const destination=id=>join(folder,id)
export const payload=(task,v)=>({Variant:v,Skip:'^('+omitted[task].join('|')+')$'})
export function settings(){
 return {edition:'diagnostic-1',basis:hash(configFile),pilot:hash('runs/field-130/pilot.json'),count:repeats,omitted,names,limits,
  files:hashes(own),fixtures,supplemental:true}
}
export function validateDiagnostic(){
 const spec=read(specification)
 assert.deepEqual(spec,settings())
}
export function fixture(task){
 const changes=control(task,'reference')
 delete changes[task+'/feature_test.go']
 changes[task+'/known_test.go']=readFileSync(own+'/'+task+'_fixture_test.go.txt')
 return changes
}
export function inputFor(id,cfg){
 if(fixtures.includes(id)){
  const task=id.slice(4)
  return {task,changes:fixture(task)}
 }
 const j=cfg.jobs.find(x=>x.id===id)
 assert(j)
 const {m,changes}=submission(j,cfg)
 return {task:j.task,changes:!m.submitted?null:changes}
}
export function fingerprint(changes){
 return Object.fromEntries(Object.entries(changes??{}).map(([p,v])=>[p,sha(v)]))
}
export function overlay(task,changes){
 const f=task==='works'?'works/http.go':'relay/run.go'
 const pattern=task==='works'?/^(func\s*\(\s*\w+\s+\*Service\s*\)\s*)ServeHTTP(\s*\()/gm:/^(func\s+)Run(\s*\()/gm
 const old=task==='works'?'fieldOriginalHandler':'fieldOriginalRun'
 const files=new Set([f,...Object.keys(changes).filter(k=>!k.endsWith('_test.go'))])
 const found=[]
 for(const path of files){
  const src=String(changes[path]??readFileSync(join(taskDir(task),path)))
  const matches=[...src.matchAll(pattern)]
  if(matches.length>1)return null
  if(matches.length===1)found.push({path,src})
 }
 if(found.length!==1)return null
 const {path,src}=found[0]
 const wrapper=task+'/field_observe.go',test=task+'/field_observe_test.go'
 if(Object.hasOwn(changes,wrapper)||Object.hasOwn(changes,test))return null
 return {...changes,[path]:src.replace(pattern,'$1'+old+'$2'),[wrapper]:readFileSync(own+'/'+task+'.go.txt'),
  [test]:readFileSync(own+'/witness_test.go.txt','utf8').replace('package PACKAGENAME','package '+task)}
}
export function observation(task,variant,r,build){
 const clean=checkRun(r,build.image,payload(task,variant))
 const raw=r.stdout+'\n'+r.stderr
 const w=[...raw.matchAll(/^FIELD_WITNESS (\w+) (\d+) (\d+)$/gm)]
 const seen=w.length===1&&w[0][1]===variant
 const opportunities=seen?Number(w[0][2]):null,applied=seen?Number(w[0][3]):null
 const fails=[...r.stdout.matchAll(/^\s*--- FAIL: (\S+)/gm)].map(x=>x[1])
 const passed=[...r.stdout.matchAll(/^--- PASS: (\S+)/gm)].map(x=>x[1])
 const at=[...r.stdout.matchAll(/^\s*([a-zA-Z][A-Za-z0-9_]*_test\.go:\d+):/gm)].map(x=>x[1])
 const lines=[...new Set(at.filter(s=>Object.hasOwn(build.content,task+'/'+s.split(':')[0])))]
 const abnormal=!seen||!!r.error||r.oom||![0,1].includes(r.exit)||applied>opportunities||
  /panic:|fatal error:|test timed out after|signal: killed/i.test(raw)||
  [...passed,...fails].some(n=>omitted[task].includes(n.split('/')[0]))
 return {abnormal,opportunities,applied,passed,fails,lines,exit:r.exit,
  ok:!!(clean&&!abnormal&&!fails.length&&passed.length),failed:!abnormal&&r.exit===1&&!!fails.length}
}
const common=(runs,k)=>runs[0][k].filter(v=>runs.every(r=>r[k].includes(v)))
export function decide(ctrl,runs){
 const witness={applied:runs.map(r=>r.applied),opportunities:runs.map(r=>r.opportunities)}
 const status=(value,more={})=>({state:value,...witness,...more})
 if(ctrl.length!==repeats||!ctrl.every(r=>r.ok&&r.applied===0&&r.opportunities===0)||!common(ctrl,'passed').length)return status('control')
 if(runs.length!==repeats||runs.some(r=>r.abnormal))return status('review')
 const allApplied=runs.every(r=>r.applied>0)
 const allUnchanged=runs.every(r=>r.applied===0)
 if(allUnchanged&&runs.every(r=>r.ok)){
  if(runs.every(r=>r.opportunities===0))return status('untouched')
  if(runs.every(r=>r.opportunities>0))return status('unchanged')
 }
 if(!allApplied)return status('review')
 if(runs.every(r=>r.ok))return status('missed')
 const test=common(runs,'fails')[0]
 const line=common(runs,'lines').find(v=>!ctrl.some(c=>c.lines.includes(v)))
 return runs.every(r=>r.failed)&&test&&line?status('caught',{test,line}):status('review')
}
export const notes={caught:'稳定检出',missed:'触发未检出',untouched:'未触发',unchanged:'改动未产生可见偏差',control:'对照不稳',review:'待复核',unavailable:'不可判定'}
export function summarize(task,build,samples){
 const rows=[]
 const list=variants(task)
 const views=Object.fromEntries(list.map(k=>[k,(samples[k]??[]).map(r=>observation(task,k,r,build))]))
 for(const variant of list.slice(1)){
  const result=build.image?decide(views.control,views[variant]):{state:'unavailable'}
  rows.push({variant,name:names[task][variant],...result})
 }
 const reliable=rows.every(r=>!['control','unavailable'].includes(r.state))
 const count=k=>rows.filter(r=>r.state===k).length
 return {task,rows,reliable,detected:reliable?count('caught'):null,missed:count('missed'),review:count('review'),
  untouched:count('untouched'),unchanged:count('unchanged'),runs:Object.values(samples).flat().length}
}
