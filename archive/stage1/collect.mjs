// Run exactly one paid/plan-backed candidate per invocation. Never auto-retry.
import fs from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { spawn, execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { tmpdir } from 'node:os'
const here=dirname(fileURLToPath(import.meta.url))
const plan=JSON.parse(fs.readFileSync(join(here,'plan.json')))
const [batch,model]=process.argv.slice(2)
if(!/^[a-z0-9-]{2,48}$/.test(batch || '') || !plan.models.includes(model)) throw Error('usage: node stage1/collect.mjs <new-batch> <model-id>')
const root=resolve(here,'../runs',batch), out=join(root,model)
const sha=v=>createHash('sha256').update(v).digest('hex')
const digest=file=>sha(fs.readFileSync(file))
const source=join(here,'task')
const names=['go.mod','TASK.md','contract.go','main.go','service.go']
const command='codex'
const cli=execFileSync(command,['--version'],{encoding:'utf8'}).trim()
const prompt='请先阅读本目录 TASK.md、contract.go 和 service.go，按题面完成一次独立的 Go 开发任务。只在当前目录工作。需要编译或跑测试时用 CGO_ENABLED=0 GOPROXY=off GOCACHE="$PWD/.buildcache" go test ./...。不要读取工作目录以外的项目资料，也不要启动其他代理。完成后简短说明。'
const flags=['--no-daemon','-a','never','exec','--ephemeral','--skip-git-repo-check','--ignore-user-config','--sandbox','workspace-write','--json','--color','never',
 '-c','model_reasoning_effort="'+plan.effort+'"','-c','web_search="disabled"','-c','agents.enabled=false',
 '--disable','apps','--disable','plugins','--disable','memories','--disable','hooks','--disable','browser_use','--disable','computer_use']
const common={cli,flags,prompt,limit:plan.maxSeconds,effort:plan.effort,plan:digest(join(here,'plan.json')),files:Object.fromEntries(names.map(n=>[n,digest(join(source,n))]))}
const configHash=sha(JSON.stringify(common))
fs.mkdirSync(root,{recursive:true})
const file=join(root,'inputs.json')
try{fs.writeFileSync(file,JSON.stringify(common,null,2),{flag:'wx'})}catch(e){if(e.code!='EEXIST'||sha(JSON.stringify(JSON.parse(fs.readFileSync(file))))!==configHash)throw e}
fs.mkdirSync(out)
const temp=fs.mkdtempSync(join(tmpdir(),'delivery-candidate-'))
for(const n of names) fs.copyFileSync(join(source,n),join(temp,n))
const start=Date.now()
const meta={model,configHash,startedAt:new Date(start).toISOString(),cli,effort:plan.effort,reroutes:[],events:0}
const save=()=>fs.writeFileSync(join(out,'attempt.json'),JSON.stringify(meta,null,2))
save()
console.log(model,'started',meta.startedAt,configHash)
const safeEnv=Object.fromEntries(['HOME','USER','LOGNAME','SHELL','TMPDIR','PATH','LANG','LC_ALL','CODEX_HOME','HTTPS_PROXY','HTTP_PROXY','NO_PROXY'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
const proc=spawn(command,[...flags,'-m',model,'-'],{cwd:temp,env:safeEnv,stdio:['pipe','pipe','pipe'],detached:true})
proc.stdin.on('error',()=>{})
proc.stdin.end(prompt)
let diagnostic=''
proc.stderr.on('data',b=>{diagnostic=(diagnostic+b.toString()).slice(-6000)})
const timer=setTimeout(()=>{meta.timedOut=true;try{process.kill(-proc.pid,'SIGKILL')}catch{}},plan.maxSeconds*1000)
const complete=new Promise((ok,fail)=>{proc.on('error',fail);proc.once('close',(code,signal)=>ok({code,signal}))})
const log=join(out,'events.jsonl')
for await(const line of createInterface({input:proc.stdout})){
 let e
 try{e=JSON.parse(line)}catch{continue}
 const info={ms:Date.now()-start,type:e.type,item:e.item?.type}
 meta.events++
 if(e.thread_id)meta.thread=e.thread_id
 if(e.model)info.model=e.model
 if(e.usage)meta.usage=e.usage
 if(e.type==='turn.completed')meta.completed=true
 if(e.type==='turn.failed'||e.type==='error'){info.error=String(e.error?.message??e.message).slice(0,800);console.log(model,info.error)}
 if(/rerout|fallback|switched.+model/i.test(e.type+' '+(e.message||'')))meta.reroutes.push(info)
 if(e.item?.type==='command_execution'){info.command=e.item.command?.slice(0,300);info.exit=e.item.exit_code}
 if(e.item?.type==='file_change')info.files=e.item.changes?.map(x=>x.path.split('/').pop())
 if(e.type==='item.completed' && e.item?.type==='agent_message')fs.writeFileSync(join(out,'answer.txt'),e.item.text||'')
 fs.appendFileSync(log,JSON.stringify(info)+'\n')
 if(meta.events%8===0){console.log(model,info.ms,info.type,info.item);save()}
}
Object.assign(meta,await complete)
clearTimeout(timer)
meta.elapsedMS=Date.now()-start
meta.finishedAt=new Date().toISOString()
meta.changes=[]
meta.frozen={}
for(const n of [...names,'service_test.go']){
 const f=join(temp,n)
 if(!fs.existsSync(f)||!fs.lstatSync(f).isFile()||fs.statSync(f).size>1024*1024){if(n!=='service_test.go')meta.changes.push(n);continue}
 const h=digest(f)
 if(h!==common.files[n])meta.changes.push(n)
 if(n==='service.go'||n==='service_test.go'){fs.writeFileSync(join(out,n+'.txt'),fs.readFileSync(f),{flag:'wx',mode:0o444});meta.frozen[n]=h}
}
meta.submitted=!!(meta.code===0&&meta.completed&&meta.changes.includes('service.go')&&meta.frozen['service.go'])
save()
console.log(JSON.stringify(meta))
if(!meta.submitted){
 console.error(diagnostic.replace(/(?:sk-|Bearer )\S+/g,'[redacted]'))
 process.exitCode=1
}
