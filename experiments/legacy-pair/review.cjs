const fs=require('node:fs'),cp=require('node:child_process'),crypto=require('node:crypto'),path=require('node:path')
const root=process.env.REVIEW
const exe=JSON.parse(fs.readFileSync('.local/repair-140-tools.json','utf8')).agy
const model='gemini-4-neon-medium',effort='medium',prompt='只用 read_file 独立复核 INDEX.md 中两版题的可比性与验收公正性。不要用记忆和外部搜索。给出可复现依据，区分会改变判分的阻断项和建议。'
const tags=process.argv.slice(2)
const hash=v=>crypto.createHash('sha256').update(v).digest('hex'),stringify=o=>JSON.stringify(o,null,2)
if(!fs.readFileSync(root+'/models.txt','utf8').split('\n').some(r=>r.split(/\s+/)[0]===model))throw Error('profile unavailable')
const version=cp.execFileSync(exe,['--version'],{cwd:root,encoding:'utf8'}).trim()
const stamp=()=>new Date().toISOString()
const meta={client:'agy',model,effort,version,prompt,started:stamp()}
fs.writeFileSync(root+'/started.json',stringify(meta),{flag:'wx',mode:0o600})
function verify(tag,dir=path.join(root,tag)){
 const cfg=JSON.parse(fs.readFileSync(path.join(root,tag+'-input.json'),'utf8'))
 const files=fs.readdirSync(dir,{recursive:true,encoding:'utf8'}).filter(k=>!fs.statSync(path.join(dir,k)).isDirectory())
 return files.length===Object.keys(cfg.files).length&&files.every(k=>{const p=path.join(dir,k);return fs.lstatSync(p).isFile()&&cfg.files[k]===hash(fs.readFileSync(p))})
}
if(!tags.every(tag=>verify(tag)))throw Error('input changed')
async function run(tag){
 const dir=path.join(root,tag)
 const {openSession,agyFlags}=await import('../../v191/runner/isolation.mjs')
 const session=openSession({provider:'agy',scope:'assessment-review'})
 try{
  session.authenticate(exe)
  const {cwd,env}=session
  fs.mkdirSync(cwd)
  const files=JSON.parse(fs.readFileSync(path.join(root,tag+'-input.json'),'utf8')).files
  for(const name of Object.keys(files)){
   const dest=path.join(cwd,name)
   fs.mkdirSync(path.dirname(dest),{recursive:true})
   fs.copyFileSync(path.join(dir,name),dest,fs.constants.COPYFILE_EXCL)
   fs.chmodSync(dest,0o400)
  }
  if(!verify(tag,cwd))throw Error('review copy mismatch')
  const flags=agyFlags({model,effort},prompt,{log:session.log,review:true,minutes:18})
  const file=path.join(root,tag+'.jsonl')
  fs.writeFileSync(file,'',{flag:'wx',mode:0o600})
  const started=stamp()
  const proc=session.attach(cp.spawn(exe,flags,{cwd,env,stdio:['ignore','pipe','pipe'],detached:true}))
  const done=new Promise(resolve=>{proc.on('close',code=>resolve(code??1));proc.on('error',()=>resolve(1))})
  const lines=require('node:readline').createInterface({input:proc.stdout})
  for await(const line of lines){
   const event=JSON.parse(line)
   session.observe(event)
   const step=event.step_update
   if(step?.tool_name&&step.tool_name!=='read_file')throw Error('review must be read only')
   // Export only the reviewer verdict, model ID and paths relative to the sealed input.
   if(event.init||event.result||step?.tool_name){
    const entry=step?.tool_name?{step_update:{state:step.state,tool_name:step.tool_name,
     tool_info:{parameters:{Path:step.tool_info?.parameters?.Path}}}}:event
    fs.appendFileSync(file,JSON.stringify(entry).replaceAll(cwd,dir)+'\n')
   }
  }
  const code=await done
  const alerts=session.finish()
  const unchanged=verify(tag)&&verify(tag,cwd)
  const record={...meta,tag,started,ended:stamp(),isolation:session.receipt,code:alerts.length||!unchanged?1:code,unchanged}
  fs.writeFileSync(path.join(root,tag+'-state.json'),stringify(record),{flag:'wx',mode:0o600})
  console.log(tag,record.code,record.unchanged,record.ended)
  if(record.code!==0)process.exitCode=1
 }finally{session.dispose()}
}
Promise.allSettled(tags.map(run)).then(results=>{
 for(const r of results)if(r.status==='rejected'){console.error(r.reason.message);process.exitCode=1}
})
