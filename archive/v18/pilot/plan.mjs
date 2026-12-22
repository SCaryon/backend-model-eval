import assert from 'node:assert/strict'
import fs from 'node:fs'
import {resolve,join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {root,raw,tasks,regular,pilot,tickets,size,version,profiles,limits,base,read,stamp,hash,hashes,write,manifest,list,series} from '../common.mjs'
import {calibrate,controls} from '../business/calibrate.mjs'
import {plan} from '../business/plan.mjs'
import {checks,cause} from '../business/catalog.mjs'
import {seeds,target,expected} from '../business/load.mjs'
import {shaObj} from '../common.mjs'
import {thresholds} from './gate.mjs'

export const configFile=root+'/inputs.json'
export const privateTools='.local/repair-140-tools.json'
export const dataDir=id=>join(root,'submissions',id)
export const evidenceDir=id=>join(raw,id)
const prior=read('runs/workshop-160/inputs.json')
const lineup=['astra62-medium','astra63-medium','astra62-high','astra63-high'].map(id=>profiles.find(p=>p.id===id))
export function assignments(phase='pilot'){
 assert(['regular','pilot'].includes(phase))
 const tasks=phase==='pilot'?pilot:regular,jobs=[]
 for(const n of series)for(let j=0;j<tasks.length;j++)for(let i=0;i<lineup.length;i++){
  const p=lineup[(i+n-1)%lineup.length],task=tasks[(j+i+n-1)%tasks.length]
  jobs.push({id:p.id+'-'+task+'-'+n,profile:p.id,tool:p.tool,effort:p.effort,model:p.model,n,phase,task})
 }
 return jobs
}
export function permitted(cfg,phase){
 assert.equal(phase,'pilot','this campaign is limited to the v1.8 calibration')
 return cfg.jobs
}
function programs(){
 return manifest(['v18/common.mjs','v18/catalog.mjs','v18/protocol.test.mjs',root+'/preflight.json','undo/catalog.mjs','undo/slim.mjs','repair/control/source.mjs','field/plan.mjs','v18/protocol.md','models.mjs','field/lib.mjs','field/collect.mjs',
 'compat/plan.json','repair/lib.mjs','repair/control/marker.go.txt','repair/judge/tests.mjs','repair/judge/box.mjs','repair/judge/build.mjs',
 'repair/judge/Race.Dockerfile','stage1/Dockerfile','lab/common.mjs','lab/desk/history_test.go','runs/workshop-160/inputs.json',controls,
 'workshop/common.mjs','workshop/relay/wrapper.go.txt',
 ...list('lab/business','workshop/business','workshop/answer','workshop/fixtures','v18/answer','v18/fixtures','v18/runtime','v18/business','v18/pilot')])
}
export function specification(){
 const pack=t=>[...series.map(n=>plan(t,n)),plan(t,1,true)].map(({meta,signature})=>({meta,signature}))
 const by=f=>Object.fromEntries(tasks.map(t=>[t,f(t)]))
 return {version,load:{seeds,target,digests:seeds.map(seed=>shaObj(expected(seed,80000)))},profiles:lineup,tickets,regular,pilot,limits,thresholds,
  prompt:'请独立处理当前 Go 项目中的工单。阅读 TASK.md 和 BOUNDS.md，检查项目及产品约定，直接实现需求并补行为回归测试。执行本地验证，简短说明方案和验证结果。只在项目内操作，不联网，不访问父目录或其他项目，不调用其他模型，不提交 Git。以本工作目录中的文件交付。',
  flags:{codex:prior.flags.codex},cli:{codex:prior.cli.codex},
  jobs:assignments('pilot'),maxConcurrentPerCLI:3,attemptsPerJob:1,
  tasks:by(t=>hashes(base(t))),sizes:by(size),plans:by(pack),checks,cause,programs:programs()}
}
export function validate(cli=false){
 const f=read(configFile)
 const {preparedAt,seenAt,choices,...other}=f
 assert.deepEqual(other,specification())
 for(const p of lineup)assert(choices.some(c=>c.model===p.model&&c.efforts.includes(p.effort)),p.id)
 assert.equal(f.jobs.length,24)
 assert.equal(new Set(f.jobs.map(j=>j.id)).size,24)
 for(const t of tasks)assert.equal(f.jobs.filter(j=>j.task===t).length,12)
 assert(f.jobs.every(j=>tasks.includes(j.task)&&j.tool==='codex'))
 assert(Date.parse(preparedAt)>=Date.parse(read(controls).finished))
 assert(Date.parse(preparedAt)>=Date.parse(seenAt)&&Date.parse(preparedAt)-Date.parse(seenAt)<3600000)
 if(cli)assert.equal(hash(read(privateTools).codex),f.cli.codex.sha256,'CLI changed')
 return f
}
function prepare(){
 assert(!fs.existsSync(configFile)&&!fs.existsSync(root+'/submissions'))
 calibrate()
 const exe=read(privateTools).codex
 const version=execFileSync(exe,['--version'],{encoding:'utf8',timeout:45000}).trim()
 assert.deepEqual({version,sha256:hash(exe)},prior.cli.codex)
 const c=read('.local/models.json')
 assert(Date.now()-Date.parse(c.checkedAt)<3600000&&c.cli===version)
 const choices=c.models.filter(row=>lineup.some(p=>p.model===row.model))
 const spec=specification()
 write(configFile,{...spec,choices,seenAt:c.checkedAt,preparedAt:stamp()})
 validate(true)
 console.log('Frozen',hash(configFile),spec.sizes)
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.argv[2]==='prepare')prepare()
 else if(process.argv[2]==='check'){const f=validate();console.log(f.jobs.length,hash(configFile),f.sizes)}
 else if(process.argv[2]==='list')for(const t of tasks){
  console.log('v1.8 校准',tickets[t].join(' '),Object.keys(checks[t]).join(' / '),base(t))
 }
 else throw Error('use prepare, list or check')
}
