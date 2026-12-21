import {sha} from './lib.mjs'
export function category(message){
 const s=String(message??'')
 if(/quota|usage limit|limit (exceeded|reached)|resource.exhausted|rate.limit|too many requests|429/i.test(s))return 'quota'
 if(/unauth|sign.?in|login required|credentials|not logged in/i.test(s))return 'auth'
 if(/ECONN|ENOTFOUND|transport|unavailable|connection reset|network error|502 bad gateway|503 service/i.test(s))return 'transport'
 if(/permission check failed|permission denied|headless mode|invalid argument|not supported|unknown flag|ENOENT/i.test(s))return 'client'
 return 'unknown'
}
export function initial(requested){
 return {requested,observed:[],identity:'unreported',reroutes:[],failures:[],completed:false,failed:false,events:0,usage:null,tools:{},denied:0}
}
const safe=v=>typeof v==='string'&&/^[A-Za-z][\w./-]{0,100}$/.test(v)?v:null
export function event(e,m,ms){
 const type=safe(e.event||e.type)||'other'
 const v={type,ms}
 m.events++
 const id=e.init?.conversation_id||e.thread_id||e.session_id||e.result?.conversation_id
 if(id){
  const value=sha(id)
  if(m.sessionHash&&m.sessionHash!==value)m.reroutes.push('session-changed')
  m.sessionHash=value
 }
 for(const name of [e.model,e.init?.model,e.result?.model,e.metadata?.model,e.step_update?.model]){
  if(safe(name)&&!m.observed.includes(name))m.observed.push(name)
 }
 if(m.observed.length)m.identity=m.observed.every(n=>n===m.requested)?'matched':'mismatch'
 if(/rerout|fallback|switched.model/i.test(type+' '+(e.subtype||'')))m.reroutes.push(type)
 if(type==='init')v.mode=safe(e.init?.permission_mode)
 if(type==='step_update'){
  const s=e.step_update||{}
  v.state=safe(s.state)
  v.tool=safe(s.tool_name)
  if(v.tool&&v.state==='DONE')m.tools[v.tool]=(m.tools[v.tool]||0)+1
  if(v.tool&&v.state==='ERROR')v.problem=category(s.tool_info?.error?.message)
 }
 const result=e.result||{}
 if(type==='result'){
  m.denied=result.denied_actions?.length||0
  v.verdict=safe(result.status)
 }
 const bad=type==='turn.failed'||type==='error'||e.is_error===true||type==='result'&&result.status!=='SUCCESS'
 if(bad){
  m.failed=true
  v.error=category(result.error?.message||result.error||e.error?.message||e.message?.text||e.message||result.response)
  m.failures.push(v.error)
 }
 if(type==='result'||type==='turn.completed')m.completed=!bad
 if(m.failed)m.completed=false
 // A result is cumulative. Without one, add completed turns, never intermediate token updates.
 const usage=type==='result'?result.usage:type==='turn.completed'?e.usage:null
 if(usage){
  const values=Object.entries(usage).filter(([k,n])=>/^[a-z_]+$/.test(k)&&typeof n==='number'&&n>=0)
  if(values.length){
   if(type==='result'||!m.usage)m.usage={}
   for(const [k,n]of values)m.usage[k]=(m.usage[k]||0)+n
  }
 }
 return v
}
