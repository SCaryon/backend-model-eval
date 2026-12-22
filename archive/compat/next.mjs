// Explicit one-off Codex benchmark. No daemon, polling, scheduled execution or implicit model selection.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join,dirname,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {execFileSync,spawnSync} from 'node:child_process'
import {digest,hash,read,hashes,publicInput,runtimeFiles} from './catalog.mjs'
import {is120} from './archive.mjs'

const baseline='runs/matrix-102'
const supported=['minimal','low','medium','high','xhigh','max','ultra']
const batchName='matrix-102'
const safeModel=/^[a-zA-Z0-9][A-Za-z0-9._:/-]{1,120}$/
const fileJSON=(path,value)=>fs.writeFileSync(path,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600})
const copy=(src,dest)=>{
 assert(fs.lstatSync(src).isFile())
 fs.mkdirSync(dirname(dest),{recursive:true})
 fs.copyFileSync(src,dest,fs.constants.COPYFILE_EXCL)
 assert.equal(hash(src),hash(dest))
}
export function pairPlan(snapshot,reference,target,effortList='low,medium,high'){
 assert.match(reference||'',safeModel,'provide an explicit reference model')
 assert.match(target||'',safeModel,'provide an explicit candidate model')
 assert.notEqual(target,reference,'choose two different models')
 const efforts=effortList.split(',')
 assert(efforts.length&&new Set(efforts).size===efforts.length,'duplicate effort')
 assert(efforts.every(e=>supported.includes(e)),'use comma separated reasoning levels, no persistent mode')
 const rows=[reference,target].map(model=>{
  const matches=snapshot.models.filter(m=>m.model===model)
  assert.equal(matches.length,1,'model is not uniquely listed: '+model)
  return matches[0]
 })
 const candidates=[]
 for(const effort of efforts){
  for(const side of candidates.length%4?[1,0]:[0,1]){
   const row=rows[side]
   assert(row.efforts.includes(effort),row.model+' does not list '+effort)
   candidates.push({id:(side?'candidate-':'reference-')+effort,name:row.model,model:row.model,tool:'codex',effort})
  }
 }
 const plan=read('compat/plan.json')
 return {...plan,profile:'delivery-s1.2-101-codex-pair',models:candidates.map(c=>c.id),candidates}
}
export function stagePair(root,snapshot,plan,cli,toolPath){
 const certified=read(join(baseline,'inputs.json'))
 assert(is120(baseline))
 assert.equal(hash('compat/plan.json'),certified.plan)
 assert.equal(plan.preamble,certified.prompt)
 const folder=join(root,'runs',batchName)
 const local=join(root,'.local')
 fs.mkdirSync(root,{mode:0o700})
 fs.mkdirSync(local,{mode:0o700})
 fs.mkdirSync(join(folder,'collectors'),{recursive:true})
 const files=[...runtimeFiles,'stage1/Dockerfile','stage1/run.mjs',...plan.inputs.map(k=>'stage1/task/'+k),
  ...['collect.mjs','build.mjs','evaluate.mjs','audit.mjs','isolation-review.mjs','archive.mjs','probe.go.txt','retry.mjs','retry-worker.mjs','retry-audit.mjs',
    'shapes.mjs','shape-worker.mjs','shape-audit.mjs','pair-report.mjs'].map(k=>'compat/'+k)]
 for(const file of new Set(files))copy(file,join(root,file))
 const taskFiles={}
 fs.mkdirSync(join(folder,'task'))
 for(const f of plan.inputs){
  const file=join(folder,'task',f)
  const content=publicInput(f)
  fs.writeFileSync(file,content,{flag:'wx'})
  taskFiles[f]=digest(content)
  assert.equal(hash(file),taskFiles[f])
 }
 const runnerFiles=hashes()
 fileJSON(join(root,'compat/plan.json'),plan)
 fileJSON(join(folder,'plan.json'),plan)
 const common={plan:hash(join(folder,'plan.json')),seed:plan.seed,cli:{codex:cli},flags:{codex:certified.flags.codex},
  prompt:plan.preamble,limit:plan.maxSeconds,files:taskFiles,runtime:digest(JSON.stringify(runnerFiles)),runnerFiles,
  preparedAt:new Date().toISOString(),listedAt:snapshot.checkedAt,available:{codex:snapshot.models.filter(x=>plan.candidates.some(m=>m.model===x.model))},
  availability:plan.candidates.map(m=>({id:m.id,listed:snapshot.models.some(x=>x.model===m.model&&x.efforts.includes(m.effort))}))}
 assert(common.availability.every(x=>x.listed))
 fileJSON(join(folder,'inputs.json'),common)
 if(toolPath)fileJSON(join(local,batchName+'-tools.json'),{codex:toolPath})
 return common
}
function main(argv){
 const [mode,...args]=argv
 assert(['plan','live'].includes(mode),'usage: node compat/next.mjs plan REF TARGET [LEVELS] | live BATCH REF TARGET [LEVELS]')
 const name=mode==='live'?args.shift():undefined
 assert([2,3].includes(args.length),'choose two model identifiers and optionally levels')
 if(mode==='plan'){
  const cached=fs.existsSync('.local/models.json')
  const snapshot=cached?read('.local/models.json'):{models:read(join(baseline,'inputs.json')).available.codex}
  const plan=pairPlan(snapshot,...args)
  console.log(JSON.stringify({dryRun:true,source:cached?'local model list':'bundled historical model list',checkedAt:snapshot.checkedAt,
   sessions:plan.models.length,maxCodingMinutes:plan.models.length*plan.maxSeconds/60,candidates:plan.candidates},null,2))
  return
 }
 assert.match(name||'',/^[a-z0-9][a-z0-9-]{1,44}$/)
 const root=resolve('followups',name)
 assert(!fs.existsSync(root),'each live run requires a fresh name')
 const command=(exe,args)=>execFileSync(exe,args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:60000}).trim()
 const codex=fs.realpathSync(command('/usr/bin/which',['codex']))
 const cli={version:command(codex,['--version']),sha256:hash(codex)}
 command(codex,['login','status'])
 command('docker',['info','--format','{{.ServerVersion}}'])
 command('go',['version'])
 fs.mkdirSync('.local',{recursive:true})
 fs.mkdirSync('followups',{recursive:true})
 assert.equal(fs.realpathSync('followups'),resolve('followups'))
 const lock='.local/current-docker-evaluation.lock'
 const fd=fs.openSync(lock,'wx')
 let failed=false
 try{
  fs.writeFileSync(fd,JSON.stringify({pid:process.pid,batch:name,tool:'next'}))
  command(process.execPath,['models.mjs'])
  const snapshot=read('.local/models.json')
  assert.equal(cli.version,snapshot.cli)
  const plan=pairPlan(snapshot,...args)
  stagePair(root,snapshot,plan,cli,codex)
  const run=(script,...parameters)=>{
   const p=spawnSync(process.execPath,['--disable-warning=ExperimentalWarning','compat/'+script+'.mjs',...parameters],{cwd:root,stdio:'inherit'})
   if(p.error)throw p.error
   return p.status===0
  }
  for(const item of plan.candidates){
   const id=item.id
   if(!run('collect',batchName,id)){failed=true;break}
   const attempt=read(join(root,'runs',batchName,id,'attempt.json'))
   if(!attempt.submitted||attempt.reroutes.length||attempt.observedModels.some(x=>x!==item.model)){failed=true;break}
   if(!run('evaluate',batchName,id)||!run('retry','retry-102',id)||!run('shapes','shapes-102',id)){failed=true;break}
  }
  if(!run('pair-report'))failed=true
  console.log('Local evidence:',root)
 }finally{fs.closeSync(fd);fs.unlinkSync(lock)}
 if(failed)process.exitCode=1
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 assert.equal(resolve('.'),resolve(dirname(fileURLToPath(import.meta.url)),'..'),'run from the project root')
 main(process.argv.slice(2))
}
