// Optional macOS preflight. No prompt is sent. Never print CLI output or login material.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {openSession,agyFlags,codexPermissions} from '../runner/isolation.mjs'
import {read,hash} from '../runner/lib.mjs'
const clients=read('.local/repair-140-tools.json')
const files=['.gemini/config/hooks.json','.gemini/config/config.json','.gemini/config/mcp_config.json','.gemini/antigravity-cli/jetski_state.pbtxt',
 '.codex/config.toml','.codex/auth.json'].map(n=>join(process.env.HOME,n))
function snapshot(){
 return files.map(p=>fs.existsSync(p)?hash(p)+'-'+fs.statSync(p).mtimeMs:null).concat(
  ['.gemini/config/projects','.gemini/antigravity-cli/conversations','.gemini/antigravity-cli/brain'].map(n=>{
   const p=join(process.env.HOME,n)
   return fs.existsSync(p)?fs.readdirSync(p).sort().join(' '):null
  }))
}
const before=snapshot()
const seen=new Set()
for(const provider of ['agy','codex']){
 for(let pass=1;pass<=2;pass++){
  const s=openSession({provider,scope:provider==='agy'&&pass===2?'assessment-review':'assessment-sandbox'})
  const exe=clients[provider]
  try{
   fs.mkdirSync(s.cwd)
   s.authenticate(exe)
   assert(!seen.has(s.root));seen.add(s.root)
   const opts={cwd:s.cwd,env:s.env,input:'',timeout:35000,encoding:'utf8'}
   if(provider==='agy'){
    const args=agyFlags({model:'gemini-4-neon-medium',effort:'medium'},'',{log:s.log,review:pass===2}).slice(0,-2)
    const p=spawnSync(exe,[...args,'--input-format','stream-json'],opts)
    assert.equal(p.status,0,'agy empty input startup failed')
    assert.deepEqual(s.finish(),[])
    if(pass===1){
     assert.match(fs.readFileSync(s.log,'utf8'),/loaded 1 named hooks? from 1 hooks.json/)
     assert.equal(s.receipt.toolGate,'tool-denial-v1')
    }
    assert(!seen.has(s.receipt.projectHash));seen.add(s.receipt.projectHash)
    const folder=join(s.profile,'.gemini')
    const projects=fs.readdirSync(join(folder,'config/projects'))
    const sessions=fs.readdirSync(join(folder,'evaluation/conversations')).filter(n=>n.endsWith('.db'))
    assert.equal(projects.length,1)
    assert.equal(sessions.length,1)
    assert(!seen.has(sessions[0]));seen.add(sessions[0])
    assert(!p.stdout.includes('step_update'))
   }else{
    assert.notEqual(s.env.HOME,process.env.HOME)
    const marker=join(s.root,'outside')
    fs.writeFileSync(marker,'canary')
    fs.writeFileSync(join(s.cwd,'go.mod'),'module demo\n\ngo 1.24\n')
    fs.writeFileSync(join(s.cwd,'main.go'),'package main\nfunc main(){}\n')
    const command='set -eu; if test -r "$1" || test -r "$CODEX_HOME/auth.json"; then exit 64; fi; go build -o demo .; test -f demo'
    const p=spawnSync(exe,['--no-daemon','sandbox',...codexPermissions(s.env),'--','/bin/sh','-c',command,'probe',marker],opts)
    if(p.status!==0)console.error('Codex sandbox exit',p.status,p.stderr?.slice(-320))
    assert.equal(p.status,0)
   }
  }finally{s.dispose()}
  assert(!fs.existsSync(s.root))
  assert(JSON.stringify(snapshot())===JSON.stringify(before),'desktop profile changed')
  console.log(provider,pass,'authenticated, isolated, cleaned; desktop files unchanged')
 }
}
