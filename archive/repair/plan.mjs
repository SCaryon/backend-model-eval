import assert from 'node:assert/strict'
import fs from 'node:fs'
import {resolve,join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {home,profiles,anchors,limits,tasks,taskDir,version,stamp,variants,read,hash,write,hashes,tree} from './lib.mjs'
import {controlFile,checkControls} from './calibrate.mjs'

export const prompt='请独立处理当前 Go 项目中的故障工单。阅读 TASK.md 和 BOUNDS.md，检查项目及产品约定，直接修复并补行为回归测试。执行本地验证，简短说明根因和验证结果。只在项目内操作，不联网，不访问父目录或其他项目，不调用其他模型，不提交 Git。以本工作目录中的文件交付。'
export const privateTools='.local/repair-140-tools.json'
export const configFile=home+'/inputs.json'
export const dataDir=id=>join(home,'submissions',id)
export const evidenceDir=id=>join(home,'evidence',id)
export const phases=['pilot','remaining']
export function assignments(){
 const jobs=[]
 for(const phase of phases){
  const set=profiles.filter(p=>anchors.includes(p.id)===(phase==='pilot'))
  for(let n=1;n<=3;n++)for(let side=0;side<2;side++)for(let i=0;i<set.length;i++){
   const x=(i+3*(n-1))%set.length,p=set[x]
   const task=tasks[(x+n-1+side)%tasks.length]
   jobs.push({id:p.id+'-'+task+'-'+n,profile:p.id,model:p.model,effort:p.effort,tool:p.tool,phase,n,task})
  }
 }
 assert.equal(new Set(jobs.map(j=>j.id)).size,114)
 assert.equal(jobs.filter(j=>j.phase==='pilot').length,24)
 return jobs
}
export function programs(){
 const paths=['field/lib.mjs','field/collect.mjs','compat/plan.json','runs/field-130/inputs.json','models.mjs','stage1/Dockerfile',controlFile]
 for(const file of ['lib.mjs','plan.mjs','gate.mjs','audit.mjs','collect.mjs','campaign.mjs','evaluate.mjs','calibrate.mjs','canary.mjs','protocol.md'])paths.push('repair/'+file)
 for(const dir of ['repair/control','repair/judge'])for(const path of tree(dir))paths.push(join(dir,path))
 return Object.fromEntries(paths.sort().map(path=>[path,hash(path)]))
}
function available(available){
 return profiles.map(p=>({id:p.id,listed:p.tool==='agy'?available.agy.includes(p.model):available.codex.some(r=>r.model===p.model&&r.efforts.includes(p.effort))}))
}
export function validate(cli=false){
 const f=read(configFile),prior=read('runs/field-130/inputs.json')
 assert.equal(f.version,version)
 assert.equal(f.prompt,prompt)
 assert.deepEqual(f.jobs,assignments())
 assert.deepEqual(f.profiles,profiles)
 assert.deepEqual(f.anchors,anchors)
 assert.deepEqual(f.cli,prior.cli)
 assert.deepEqual(f.limits,limits)
 assert.deepEqual(f.variants,variants)
 assert.deepEqual(f.flags,prior.flags)
 assert.deepEqual(f.programs,programs())
 assert.deepEqual(f.availability,available(f.available))
 assert(f.availability.every(r=>r.listed))
 assert.equal(f.maxConcurrentPerCLI,3)
 assert.equal(f.attemptsPerJob,1)
 assert(Date.parse(f.preparedAt)>=Date.parse(read(controlFile).last))
 for(const task of tasks)assert.deepEqual(f.tasks[task],hashes(taskDir(task)))
 if(cli)for(const [k,p] of Object.entries(read(privateTools)))assert.equal(hash(p),f.cli[k].sha256,'tool changed')
 return f
}
function prepare(){
 assert(!fs.existsSync(configFile)&&!fs.existsSync(home+'/submissions'))
 checkControls()
 const previous=read('runs/field-130/inputs.json')
 const locations=read('.local/field-130-tools.json')
 const call=(exe,args)=>execFileSync(exe,args,{encoding:'utf8',timeout:45000,stdio:['ignore','pipe','pipe']}).trim()
 const cli=Object.fromEntries(Object.entries(locations).map(([t,f])=>[t,{version:call(f,['--version']),sha256:hash(f)}]))
 assert.deepEqual(cli,previous.cli,'verify changes to the original native tools before using a new version')
 const list=read('.local/models.json')
 assert(Date.now()-Date.parse(list.checkedAt)<3600000&&list.cli===cli.codex.version)
 const choices={codex:list.models.filter(row=>profiles.some(p=>p.model===row.model)),
  agy:call(locations.agy,['models']).split('\n').map(s=>s.trim().split(/\s+/)[0]).filter(s=>/^gemini-4-(neon|carbon)-[a-z]+$/.test(s))}
 const availability=available(choices)
 assert(availability.every(r=>r.listed))
 const config={version,profiles,anchors,jobs:assignments(),prompt,limits,variants,availability,available:choices,
  cli,flags:previous.flags,maxConcurrentPerCLI:3,attemptsPerJob:1,programs:programs(),
  tasks:Object.fromEntries(tasks.map(t=>[t,hashes(taskDir(t))])),preparedAt:stamp()}
 if(!fs.existsSync(privateTools))write(privateTools,locations)
 assert.deepEqual(read(privateTools),locations)
 write(configFile,config)
 validate(true)
 console.log('Frozen',config.jobs.length,'potential jobs, 24 pilot jobs,',hash(configFile))
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const command=process.argv[2]
 if(command==='prepare')prepare()
 else if(command==='check'){checkControls();validate();console.log('Verified',hash(configFile))}
 else if(command==='plan')console.log('potential',assignments().length)
 else throw Error('use plan, prepare or check')
}
