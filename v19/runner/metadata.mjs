import {sha} from './lib.mjs'
const word=v=>typeof v==='string'&&/^[A-Za-z0-9_./:-]{1,96}$/.test(v)?v:undefined
const category=s=>/quota|too many requests|limit reached|usage limit|resource_exhausted|rate.limit|429/i.test(s)?'quota':
 /unauth|log.?in|credentials|permission denied/i.test(s)?'login':/timeout|unavailable|connection|network|ECONN/i.test(s)?'transport':'cli'
export function metaEvent(e,ms,m){
 const v={ms,type:word(e.type||e.event)||'unknown',item:word(e.item?.type)}
 const note=(name,command)=>{
  if(!word(name))return
  m.tools[name]=(m.tools[name]||0)+1
  v.tools=[...(v.tools||[]),name]
  if(typeof command==='string'&&/\bgo\s+test\b/.test(command))v.goTest=true
 }
 const fail=x=>{
  v.error=category(String(x||'cli'))
  if(m.failures.length<12)m.failures.push(v.error)
 }
 for(const n of [e.model,e.model_id,e.message?.model,e.result?.model,e.metadata?.model,e.init?.model,e.step_update?.model]){
  if(word(n)&&!m.observed.includes(n))m.observed.push(n)
 }
 const thread=e.thread_id||e.init?.conversation_id||e.session_id
 if(typeof thread==='string'&&!m.sessionHash)m.sessionHash=sha(thread)
 if(e.event==='init')v.mode=word(e.init?.permission_mode)
 if(e.event==='step_update'){
  const step=e.step_update||{}
  v.step=word(step.step_type)
  v.state=word(step.state)
  if(step.state==='DONE')note(step.step_type)
 }
 if(e.event==='result'){
  v.status=word(e.result?.status)
  m.completed=v.status==='SUCCESS'
  if(!m.completed)fail(e.result?.error||v.status)
 }
 if(e.type==='turn.completed')m.completed=true
 if(e.type==='error'||e.type==='turn.failed'||e.is_error===true||e.subtype==='error')fail(e.error?.message||e.message?.text||e.message||e.error)
 if(/rerout|fallback|switched.+model/i.test(v.type+' '+(e.subtype||'')+' '+(typeof e.message==='string'?e.message:'')))m.reroutes.push(v.type)
 if(e.type==='item.completed'&&e.item?.type==='command_execution'){note('command_execution',e.item.command);v.exit=e.item.exit_code}
 if(e.type==='item.completed'&&e.item?.type==='file_change')note('file_change')
 if(e.type==='tool_use'||e.type==='tool_call')note(e.tool_name||e.name,e.input?.command)
 if(Array.isArray(e.message?.content))for(const p of e.message.content){
  if(p.type==='tool_use')note(p.name,p.input?.command||p.input?.CommandLine)
  if(p.type==='tool_result'&&p.is_error)v.toolError=true
 }
 const usage=e.usage||e.result?.usage||e.stats
 if(usage&&typeof usage==='object'){
  const data=Object.entries(usage).filter(([k,v])=>typeof v==='number'&&/^[a-z_0-9]+$/i.test(k))
  if(data.length)m.usage=Object.fromEntries(data)
 }
 return v
}
