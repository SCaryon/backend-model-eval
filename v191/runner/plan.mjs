import assert from 'node:assert/strict'
import fs from 'node:fs'
import {basename,dirname,join,resolve}from 'node:path'
import {execFileSync} from 'node:child_process'
import {digest,hash,hashes,policy,read,source,stamp,version,write} from './lib.mjs'
import {contract} from './contract.mjs'
import {specId} from './judge.mjs'
const series={neon:4,carbon:3,helium:4,hydrogen:4}
export function profiles(picker){
 const rows=picker.trim().split(/\r?\n/).map(line=>line.split(/\s+/)[0])
 const out=[]
 for(const [family,n]of Object.entries(series)){
  for(const effort of ['low','medium','high','xhigh'].slice(0,n)){
   const matching=rows.filter(k=>new RegExp('^gemini-(?:4-)?'+family+'-'+effort+'$').test(k))
   assert.equal(matching.length,1,family+' '+effort+' is unavailable or ambiguous')
   out.push({family,effort,model:matching[0]})
  }
 }
 return out
}
export function assignments(tasks,models){
 assert.equal(tasks.length,new Set(tasks).size)
 assert(tasks.length&&tasks.every(t=>/^[a-zA-Z][\w-]{0,39}$/.test(t)))
 const jobs=[]
 // Interleave tasks, families and effort levels. No repeats or fallbacks.
 const grouped=['low','medium','high','xhigh'].flatMap(e=>models.filter(x=>x.effort===e))
 for(let round=0;round<tasks.length;round++)for(let i=0;i<grouped.length;i++){
  const model=grouped[(i+round*4)%grouped.length],task=tasks[(grouped.indexOf(model)+round)%tasks.length]
  jobs.push({...model,task,id:model.model+'-'+task})
 }
 assert.equal(new Set(jobs.map(j=>j.id)).size,tasks.length*models.length)
 return jobs
}
export const prompt='请独立处理当前 Go 项目中的工单。阅读 TASK.md 和 BOUNDS.md，检查项目及产品约定，直接实现需求并为每个目标包补行为回归测试。执行本地验证，简短说明方案和验证结果。只在项目内操作，不联网，不访问父目录或其他项目，不调用其他模型，不提交 Git。以本工作目录中的文件交付。'
export const settings={permissions:{deny:['unsandboxed(*)','mcp(*)','read_url(*)','execute_url(*)','search_web(*)','invoke_subagent(*)','define_subagent(*)','browser_subagent(*)',...['Documents','Desktop','.codex','.gemini','.ssh'].map(k=>'read_file({home}/'+k+')')]}}
export function flags(job,home){
 return ['--mode','auto','--sandbox','--no-server','--settings',JSON.stringify(settings).replaceAll('{home}',home),'--output-format','stream-json','--print-timeout',policy.minutes+'m','--model',job.model,'--effort',job.effort,'-p',prompt]
}
export const immutable=()=>digest(hashes(join(source,'runner')))
export function init(path){
 const {exe,materials,tasks,picker}=read(join(path,'local.json'))
 const models=profiles(fs.readFileSync(picker,'utf8'))
 const engine=execFileSync(exe,['--version'],{encoding:'utf8'}).trim()
 const inputs=Object.fromEntries(tasks.map(t=>[t,specId(contract(join(materials,t)))]))
 const plan={version,created:stamp(),policy,prompt,settings,engine,exeHash:hash(exe),programs:immutable(),inputs,tasks,models,jobs:assignments(tasks,models)}
 write(join(path,'plan.json'),plan)
 return plan
}
export function validate(path,live=false){
 const plan=read(join(path,'plan.json'))
 assert.equal(plan.version,version)
 assert.equal(plan.programs,immutable(),'runner no longer matches frozen plan')
 assert.deepEqual(plan.policy,policy)
 assert.equal(plan.prompt,prompt)
 assert.deepEqual(plan.settings,settings)
 assert.deepEqual(plan.jobs,assignments(plan.tasks,plan.models))
 const local=read(join(path,'local.json'))
 if(live)assert.equal(hash(local.exe),plan.exeHash,'client changed')
 return {local,plan}
}
export function taskInput(context,task){
 const c=contract(join(context.local.materials,task))
 assert.equal(specId(c),context.plan.inputs[task])
 return c
}
