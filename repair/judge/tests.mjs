import assert from 'node:assert/strict'
import {checkRun} from './box.mjs'
import {oldTests,limits,cases,external,variants} from '../lib.mjs'

const passed=raw=>[...raw.matchAll(/^--- PASS: (Test\S*) \(/gm)].map(m=>m[1])
const crashed=raw=>/^(?:panic:|fatal error:|signal: killed|runtime: out of memory)/m.test(raw)
export function publicStatus(task,b,r){
 if(!b.test.image)return {pass:false,reason:'测试构建失败',added:[],old:false}
 const clean=checkRun(r,b.test.image,'test',null)
 const names=passed(r.stdout)
 const old=oldTests[task].every(n=>names.includes(n))
 const added=names.filter(n=>!oldTests[task].includes(n))
 const reason=!clean?(r.oom?'测试内存耗尽':r.error??'测试未通过'):!old?'历史测试不完整':!added.length?'缺少通过的新增测试':null
 return {pass:!reason,reason,old,added}
}
export const probeLabels={caught:'稳定检出',missed:'触发未检出',untouched:'未触发',review:'待复核',control:'正常对照不稳',unavailable:'无法移植'}
export function inspectProbe(task,variant,r,build,files){
 const clean=checkRun(r,build.image,'probe',{Task:task,Variant:variant})
 const raw=r.stdout+'\n'+r.stderr
 const markers=[...raw.matchAll(/^OBSERVED_VARIANT (\w+) (\d+)$/gm)]
 const hits=markers.length===1&&markers[0][1]===variant?Number(markers[0][2]):null
 const success=passed(r.stdout)
 const failed=[...r.stdout.matchAll(/^\s*--- FAIL: (\S+) \(/gm)].map(m=>m[1])
 let current=''
 const entries=new Set()
 for(const line of r.stdout.split('\n')){
  const head=line.trim().match(/^=== (?:RUN|CONT|NAME)\s+(\S+)$/)
  if(head){current=head[1];continue}
  const a=line.match(/^\s+([A-Za-z]\w*_test\.go):(\d+):/)
  if(!a||!current||!external(a[1])||!Object.hasOwn(files,a[1]))continue
  const text=String(files[a[1]]).split('\n')[Number(a[2])-1]?.trim()
  if(text&&!/^\w+\.Logf?\s*\(/.test(text))entries.add(current+' '+a[1]+':'+a[2])
 }
 const invalid=hits===null||r.oom||r.error||![0,1].includes(r.exit)||crashed(raw)||
   [...success,...failed].some(n=>oldTests[task].includes(n.split('/')[0]))
 const ok=!!(clean&&!invalid&&!failed.length&&success.length)
 const fail=!!(!invalid&&r.exit===1&&failed.length)
 const evidence=[...entries].filter(x=>failed.includes(x.split(' ')[0]))
 return {hits,ok,fail,success,entries:[...entries],evidence,status:ok?'通过':fail?'断言失败':/test timed out after/.test(raw)||r.error==='ETIMEDOUT'?'超时':r.oom?'内存耗尽':'异常'}
}
const intersection=(arr,k)=>arr[0][k].filter(x=>arr.every(r=>r[k].includes(x)))
export function testVerdict(ctrl,list){
 if(ctrl.length!==limits.repeats||!ctrl.every(r=>r.ok&&r.hits===0)||!intersection(ctrl,'success').length)return {state:'control'}
 if(list.length!==limits.repeats||!list.every(r=>r.ok||r.fail))return {state:'review'}
 if(list.every(r=>r.ok&&r.hits===0))return {state:'untouched'}
 if(!list.every(r=>r.hits>0))return {state:'review'}
 if(list.every(r=>r.ok))return {state:'missed'}
 const common=intersection(list,'evidence').find(x=>ctrl.every(c=>!c.entries.includes(x)))
 if(common&&list.every(r=>r.fail)){
  const [test,line]=common.split(' ')
  return {state:'caught',test,line}
 }
 return {state:'review'}
}
export function gradeTests(t,b,records,changes){
 const samples={}
 for(const key of cases(t)){
  const list=records[key]??[]
  assert.equal(list.length,b?.image?limits.repeats:0)
  samples[key]=list.map(r=>inspectProbe(t,key,r,b,changes))
 }
 const rows=cases(t).slice(1).map(k=>{
  const runs=samples[k]
  const evidence=b?.image?testVerdict(samples.control,runs):{state:'unavailable'}
  return {variant:k,name:variants[t][k],...evidence,hits:runs.map(x=>x.hits),results:runs.map(x=>x.status)}
 })
 const valid=rows.every(r=>!['unavailable','control'].includes(r.state))
 return {valid,detected:valid?rows.filter(x=>x.state==='caught').length:null,rows,
  control:samples.control.map(r=>r.status),runs:Object.values(samples).flat().length}
}
