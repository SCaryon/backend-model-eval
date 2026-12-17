import {testVerdict,probeLabels} from '../../repair/judge/tests.mjs'
import {external} from '../../repair/lib.mjs'
import {series,txt} from '../common.mjs'
import {cases,variants} from './reference.mjs'
export {probeLabels}
export const old=Array.from(txt('lab/desk/history_test.go').matchAll(/^func (Test\w+)\(/gm),m=>m[1])
const passed=raw=>[...raw.matchAll(/^--- PASS: (Test\S*) \(/gm)].map(m=>m[1])
export function self(b,record){
 if(!b.test.image)return {pass:false,reason:'测试构建失败',added:[],old:false}
 const {r,clean}=record,names=passed(r.stdout)
 const all=old.every(n=>names.includes(n))
 const added=names.filter(n=>!old.includes(n))
 const reason=!clean?(r.oom?'测试内存耗尽':r.error??'测试未通过'):!all?'历史测试不完整':!added.length?'缺少通过的新增测试':null
 return {pass:!reason,reason,old:all,added}
}
export function inspect(variant,{r,clean},files){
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
 const invalid=hits===null||r.oom||r.error||![0,1].includes(r.exit)||
 /^(?:panic:|fatal error:|signal: killed|runtime: out of memory)/m.test(raw)||
 [...success,...failed].some(n=>old.includes(n.split('/')[0]))
 const ok=!!(clean&&!invalid&&!failed.length&&success.length)
 const fail=!!(!invalid&&r.exit===1&&failed.length)
 const evidence=[...entries].filter(x=>failed.includes(x.split(' ')[0]))
 return {hits,ok,fail,success,entries:[...entries],evidence,status:ok?'通过':fail?'断言失败':/test timed out after/.test(raw)||r.error==='ETIMEDOUT'?'超时':r.oom?'内存耗尽':'异常'}
}
export function transfer(b,box,overlay){
 const samples={}
 for(const v of cases)samples[v]=b.probe?.image?series.map(n=>inspect(v,box('probe','probe-'+v+'-'+n,{Variant:v}),overlay)):[]
 const rows=cases.slice(1).map(v=>{
  const runs=samples[v]
  const evidence=b.probe?.image?testVerdict(samples.control,runs):{state:'unavailable'}
  return {variant:v,name:variants[v],...evidence,hits:runs.map(r=>r.hits),results:runs.map(r=>r.status)}
 })
 const valid=rows.every(r=>!['unavailable','control'].includes(r.state))
 return {valid,detected:valid?rows.filter(x=>x.state==='caught').length:null,rows,
  control:samples.control.map(r=>r.status),runs:Object.values(samples).flat().length}
}
