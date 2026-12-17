import fs from 'node:fs'
import assert from 'node:assert/strict'
import {resolve,join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {read,digest,hash,hashes,publicTask} from './catalog.mjs'

const batch=process.argv[2]
assert.match(batch||'',/^[a-z0-9-]{2,45}$/)
const root=resolve('runs',batch), dir=join(root,'task')
assert(!fs.existsSync(root),'use a new batch')
const conf=read('compat/plan.json')
const run=(exe,args)=>execFileSync(exe,args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:40000}).trim()
const agy=resolve(process.env.AGY_BIN||'.local/agy-auth-1.5.32/antigravity')
const codex=fs.realpathSync(process.env.CODEX_BIN||run('/usr/bin/which',['codex']))
const paths={agy,codex}
const versions=Object.fromEntries(Object.entries(paths).map(([k,v])=>[k,{version:run(v,['--version']),sha256:hash(v)}]))
const offered=run(agy,['models']).split('\n').map(l=>l.trim().split(/\s+/)[0]).filter(v=>/^gemini-4-(carbon|neon)-[a-z]+$/.test(v))
const codexList=read('.local/models.json').models.filter(r=>/^gpt-6\.[23]-astra$/.test(r.model))
const availability=conf.candidates.map(c=>({id:c.id,listed:c.tool==='agy'?offered.includes(c.model):codexList.some(x=>x.model===c.model&&x.efforts.includes(c.effort))}))
fs.mkdirSync(root)
fs.mkdirSync(dir)
for(const name of conf.inputs){
 const file=join(dir,name)
 if(name==='TASK.md')fs.writeFileSync(file,publicTask())
 else fs.copyFileSync(join('stage1/task',name),file)
}
const flags={
 agy:['--mode','auto','--sandbox','--settings',JSON.stringify({permissions:{deny:['unsandboxed(*)','mcp(*)','read_url(*)','execute_url(*)',
    'read_file({home}/Documents)','read_file({home}/Desktop)','read_file({home}/.codex)','read_file({home}/.gemini)','read_file({home}/.ssh)']}}),'--disable-slash-commands','--output-format','stream-json','--print-timeout','45m','--model','{model}','--effort','{effort}'],
 codex:['--no-daemon','-a','never','exec','--ephemeral','--skip-git-repo-check','--ignore-user-config','--sandbox','workspace-write',
  '--json','--color','never','-c','model_reasoning_effort="{effort}"','-c','web_search="disabled"','-c','agents.enabled=false',
  '--disable','multi_agent','--disable','multi_agent_v2','--disable','apps','--disable','plugins','--disable','memories',
  '--disable','hooks','--disable','browser_use','--disable','computer_use','-m','{model}']
}
const common={plan:hash('compat/plan.json'),seed:conf.seed,cli:versions,flags,prompt:conf.preamble,limit:conf.maxSeconds,
 files:Object.fromEntries(conf.inputs.map(n=>[n,hash(join(dir,n))])),
 runtime:digest(JSON.stringify(hashes())),runnerFiles:hashes(),preparedAt:new Date().toISOString(),
 available:{agy:offered,codex:codexList},availability}
const save=(path,data)=>fs.writeFileSync(path,JSON.stringify(data,null,2)+'\n',{flag:'wx'})
save(join(root,'inputs.json'),common)
save(join(root,'plan.json'),conf)
save(resolve('.local',batch+'-tools.json'),paths)
console.log(batch,'tool versions',versions.agy.version,versions.codex.version,
 'listed',availability.filter(x=>x.listed).length,'of',availability.length,'task SHA256',common.files['TASK.md'])
console.log('Not listed',availability.filter(x=>!x.listed))
