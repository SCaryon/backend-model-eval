const fs=require('node:fs'),cp=require('node:child_process'),crypto=require('node:crypto'),path=require('node:path')
const root=process.env.REVIEW
const exe=JSON.parse(fs.readFileSync('.local/repair-140-tools.json','utf8')).agy
const model='gemini-4-neon-medium',effort='medium',prompt='只用 read_file 独立复核 INDEX.md 中两版题的可比性与验收公正性。不要用记忆和外部搜索。给出可复现依据，区分会改变判分的阻断项和建议。'
const tags=process.argv.slice(2)
const hash=v=>crypto.createHash('sha256').update(v).digest('hex'),stringify=o=>JSON.stringify(o,null,2)
const env={}
for(const k of ['HOME','USER','LANG','LOGNAME','LC_ALL','TMPDIR','PATH','SHELL','HTTPS_PROXY','HTTP_PROXY','NO_PROXY','ALL_PROXY'])if(process.env[k])env[k]=process.env[k]
if(!fs.readFileSync(root+'/models.txt','utf8').split('\n').some(r=>r.split(/\s+/)[0]===model))throw Error('profile unavailable')
const version=cp.execFileSync(exe,['--version'],{cwd:root,env,encoding:'utf8'}).trim()
const stamp=()=>new Date().toISOString()
const meta={client:'agy',model,effort,version,prompt,started:stamp()}
fs.writeFileSync(root+'/started.json',stringify(meta),{flag:'wx',mode:0o600})
function verify(tag){
 const dir=path.join(root,tag),cfg=JSON.parse(fs.readFileSync(path.join(root,tag+'-input.json'),'utf8'))
 const files=fs.readdirSync(dir,{recursive:true,encoding:'utf8'}).filter(k=>!fs.statSync(path.join(dir,k)).isDirectory())
 return files.length===Object.keys(cfg.files).length&&files.every(k=>{const p=path.join(dir,k);return fs.lstatSync(p).isFile()&&cfg.files[k]===hash(fs.readFileSync(p))})
}
if(!tags.every(verify))throw Error('input changed')
async function run(tag){
 const dir=path.join(root,tag)
 const settings={permissions:{allow:['read_file('+dir+'/**)'],deny:['unsandboxed(*)','command(*)','run_command(*)','define_subagent(*)','invoke_subagent(*)','browser_subagent(*)','write_to_file(*)','mcp(*)','read_url(*)','execute_url(*)','search_web(*)','write_file(*)','edit_file(*)','replace_file_content(*)','multi_replace_file_content(*)',...['Documents','Desktop','.codex','.gemini','.ssh'].map(p=>'read_file('+env.HOME+'/'+p+')'),...tags.filter(k=>k!==tag).map(k=>'read_file('+root+'/'+k+'/**)')]}}
 const fd=ext=>fs.openSync(path.join(root,tag+ext),'wx',0o600)
 const out=fd('.jsonl'),err=fd('.err')
 const started=stamp()
 const o=cp.spawn(exe,['--mode','plan','--sandbox','--no-server','--settings',JSON.stringify(settings),'--output-format','stream-json','--print-timeout','18m','--model',model,'--effort',effort,'-p',prompt],{cwd:dir,env,stdio:['ignore',out,err]})
 fs.closeSync(out);fs.closeSync(err)
 console.log(tag,started)
 const code=await new Promise(resolve=>{o.on('close',resolve);o.on('error',()=>resolve(-1))})
 const record={...meta,tag,started,ended:stamp(),code,unchanged:verify(tag)}
 fs.writeFileSync(path.join(root,tag+'-state.json'),stringify(record),{flag:'wx',mode:0o600})
 console.log(tag,code,record.unchanged,record.ended)
}
Promise.all(tags.map(run)).catch(e=>{console.error(e.message);process.exitCode=1})
