import {codexPermissions} from '../runner/isolation.mjs'
import {join} from 'node:path'
import {execFileSync}from 'node:child_process'
import assert from 'node:assert/strict'
import {read,sha,digest,hash,hashes,stamp,source,policy,version,write}from '../runner/lib.mjs'
import {assignments,prompt,immutable,taskInput}from '../runner/plan.mjs'
export {taskInput}
const argv=read(join(source,'medium/flags.json'))
const lineup=['gpt-6.2-sol','gpt-6.1-terra','gpt-6.1-sol','gpt-6-astra','gpt-6-sol','gpt-6-luna','gpt-5.6-luna']
const models=lineup.map(model=>({model,effort:'medium',family:model.slice(4)}))
export function flags(job,env){
 return [...argv.map(t=>t.replace('{model}',job.model).replace('{effort}',job.effort)),...codexPermissions(env),'-']
}
const fingerprint=()=>digest([immutable(),hashes(join(source,'medium'))])
export function init(dir,original){
 const {exe,picker}=read(join(dir,'local.json')),p=read(picker)
 const engine=execFileSync(exe,['--version'],{encoding:'utf8'}).trim()
 assert.equal(engine,p.cli)
 for(const q of models)assert(p.models.some(x=>x.model===q.model&&x.efforts.includes('medium')))
 const plan={version,provider:'codex',created:stamp(),policy,prompt,argv,engine,exeHash:hash(exe),programs:fingerprint(),inputs:original.inputs,tasks:original.tasks,models,jobs:assignments(original.tasks,models)}
 write(join(dir,'plan.json'),plan)
 return plan
}
export function validate(path,live=false){
 const plan=read(join(path,'plan.json')),local=read(join(path,'local.json'))
 assert.equal(plan.version,version)
 assert.equal(plan.provider,'codex')
 assert.equal(plan.programs,fingerprint())
 assert.equal(plan.prompt,prompt)
 assert.deepEqual(plan.models,models)
 assert.deepEqual(plan.argv,argv)
 assert.deepEqual(plan.jobs,assignments(plan.tasks,models))
 assert.deepEqual(plan.policy,policy)
 if(live)assert.equal(hash(local.exe),plan.exeHash)
 return {plan,local}
}
