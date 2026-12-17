// Frozen delivery design. All paths below are relative to the repository.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import fs from 'node:fs'
import {home,version,stamp,limits,profiles,anchors,tasks,tree,hashes,hash,sha,read,write,taskDir} from './lib.mjs'
import {calibration} from './calibrate.mjs'

export const prompt='请独立完成这个 Go 仓库的工单。先读根目录 TASK.md 和 BOUNDS.md，再检查仓库与原有测试，直接修改允许修改的文件，补充回归测试，运行本地验证并简短说明结果。仅使用当前项目和已安装的命令，不联网，不查看父目录或其他项目，不委托其他模型，不提交 Git。交付以本次工作目录中的文件为准。'
export const phases=['pilot','remaining']
export const privateTools='.local/field-130-tools.json'
export const configFile=home+'/inputs.json'
export const controlRoot='runs/field-controls'
export const dataDir=id=>join(home,'submissions',id)
export const evidenceDir=id=>join(home,'evaluations',id)
const filter=ids=>ids.map(p=>p.id)
export function assignments(){
 const jobs=[]
 for(const phase of phases)for(let n=1;n<=3;n++)for(let side=0;side<2;side++){
  // Alternate which task comes first, for each profile, in every repetition.
  const available=profiles.filter(p=>anchors.includes(p.id)===(phase==='pilot'))
  for(let ix=0;ix<available.length;ix++){
   const p=available[(ix+3*(n-1))%available.length]
   const task=tasks[(available.indexOf(p)+n-1+side)%2]
   jobs.push({id:p.id+'-'+task+'-'+n,profile:p.id,task,n,phase,tool:p.tool,model:p.model,effort:p.effort})
  }
 }
 assert.equal(new Set(jobs.map(j=>j.id)).size,114)
 assert.equal(jobs.filter(j=>j.phase==='pilot').length,24)
 return jobs
}
function paths(){
 const files=['compat/plan.json','runs/matrix-102/inputs.json','stage1/Dockerfile','runs/field-calibration.json',
  ...['lib.mjs','targets.json','calibrate.mjs','plan.mjs','collect.mjs','campaign.mjs','evaluate.mjs','audit.mjs','protocol.md'].map(p=>'field/'+p)]
 for(const folder of ['field/control','field/judge',controlRoot])for(const f of tree(folder))files.push(join(folder,f))
 return Object.fromEntries(files.sort().map(f=>[f,hash(f)]))
}
export function validate(useCli=false){
 const input=read(configFile)
 assert.equal(input.version,version)
 assert.equal(input.prompt,prompt)
 assert.deepEqual(input.jobs,assignments())
 assert.deepEqual(input.profiles,profiles)
 assert.deepEqual(input.limits,limits)
 assert.deepEqual(input.flags,read('runs/matrix-102/inputs.json').flags)
 assert.deepEqual(input.programs,paths())
 for(const task of tasks)assert.deepEqual(input.tasks[task],hashes(taskDir(task)))
 assert(input.availability.length===19&&input.availability.every(x=>x.listed))
 if(useCli){
  for(const [tool,path] of Object.entries(read(privateTools)))assert.equal(hash(path),input.cli[tool].sha256,'CLI changed')
 }
 return input
}
export function verifyControls(){
 assert.deepEqual(calibration(),read('runs/field-calibration.json'))
}
function setup(){
 assert(!fs.existsSync(home),'use the published inputs without overwriting any earlier experiment')
 verifyControls()
 const old=read('runs/matrix-102/inputs.json')
 const locations=read('.local/matrix-102-tools.json')
 const cli={}
 const call=(exe,args)=>execFileSync(exe,args,{encoding:'utf8',timeout:45000,stdio:['ignore','pipe','pipe']}).trim()
 for(const [k,f] of Object.entries(locations)){
  cli[k]={version:call(f,['--version']),sha256:hash(f)}
  assert.deepEqual(cli[k],old.cli[k])
 }
 const snapshot=read('.local/models.json')
 assert(Date.now()-Date.parse(snapshot.checkedAt)<3600000)
 const codex=snapshot.models.filter(row=>profiles.some(p=>p.model===row.model))
 const agy=call(locations.agy,['models']).split('\n').map(s=>s.trim().split(/\s+/)[0]).filter(s=>/^gemini-4-(neon|carbon)-[a-z]+$/.test(s))
 const availability=profiles.map(p=>({id:p.id,listed:p.tool==='agy'?agy.includes(p.model):codex.some(r=>r.model===p.model&&r.efforts.includes(p.effort))}))
 assert(availability.every(x=>x.listed),'a required model was not listed')
 const config={version,preparedAt:stamp(),profiles,jobs:assignments(),availability,available:{agy,codex},cli,flags:old.flags,limits,prompt,
  maxConcurrentPerCLI:3,attemptsPerJob:1,tasks:Object.fromEntries(tasks.map(k=>[k,hashes(taskDir(k))])),programs:paths()}
 write(privateTools,locations)
 write(configFile,config)
 validate(true)
 console.log('Frozen',config.jobs.length,hash(configFile),filter(profiles).join(' '))
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const action=process.argv[2]
 if(action==='prepare')setup()
 else if(action==='check'){validate();verifyControls();console.log('Verified',hash(configFile))}
 else if(action==='plan')console.log('no model calls',assignments().length,'profiles',profiles.length)
 else throw Error('use plan | prepare | check')
}
