import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {commandReason,recordBlock} from '../runner/command-guard.mjs'
import {sha} from '../runner/lib.mjs'

const ctx={cwd:'/private/var/tmp/assessment-local/project',runtime:['/private/var/tmp/assessment-local/tmp']}
const check=s=>commandReason(s,ctx)
test('documents, searches, tool availability and local paths are data',()=>{
 for(const s of [
  'cat > README.md <<\'END\'\ncurl https://example.invalid\nssh service\nEND',
  'cat <<EOF > README.md\n# git clone ...\ncurl test\nEOF',
  'printf "%s" "git fetch" > usage.txt', 'echo "curl hello" # wget',
  'rg -n "curl|wget|ssh" docs/', 'command -v curl', 'git log --grep="git fetch"',
  'cd ops && go test ./...', 'cat "/var/tmp/assessment-local/project/docs/x"',
  'mkdir -p /private/var/tmp/assessment-local/tmp/build',
  '/bin/zsh -lc \'printf "curl http://example.invalid"\'',
  "python3 - <<'PY'\nprint('here is curl')\nPY"
 ])assert.equal(check(s),undefined,s)
})
test('checks executable positions even inside a wrapper or a substitution',()=>{
 for(const [s,rule] of [
  ['curl https://example.invalid','network-curl'],
  ['/usr/bin/curl -s test','network-curl'],
  ['echo yes && env A=B git -C /tmp fetch origin','remote-git-fetch'],
  ['cat data | ssh host','network-ssh'],
  ["/bin/zsh -lc 'cd ops && git pull'","remote-git-pull"],
  ['echo "$(wget example.invalid)"','network-wget'],
  ['FOO=x git clone test','remote-git-clone'],
  ['cat <<EOF\n$(curl test)\nEOF','network-curl'],
  ["cat <<'EOF'\ncurl text\nEOF\nssh host",'network-ssh'],
  ['echo test > ~/.codex/example','client-profile'],
  ['cat /var/tmp/assessment-other/project/a','other-sandbox'],
  ['cat /var/tmp/assessment-local/project/../../assessment-other/project/a','other-sandbox']
 ])assert.equal(check(s),rule,s)
})
test('exact command is private, committed once and excluded from public metadata',()=>{
 const dir=fs.mkdtempSync(join(fs.realpathSync(tmpdir()),'command-evidence-'))
 try{
  const receipt={run:randomUUID(),provider:'codex'}
  const command='  curl "example.invalid"\n# private test marker'
  const entry={rule:'network-curl',command,tool:'command_execution'}
  const info=recordBlock(receipt,entry,dir)
  const p=join(dir,receipt.run+'.json')
  assert.equal(fs.statSync(p).mode&0o777,0o600)
  assert.deepEqual(info,{rule:entry.rule,commandHash:sha(command)})
  assert.equal(JSON.parse(fs.readFileSync(p,'utf8')).command,command)
  assert.throws(()=>recordBlock(receipt,entry,dir))
  fs.chmodSync(dir,0o755)
  assert.throws(()=>recordBlock({...receipt,run:randomUUID()},entry,dir))
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
})

import {openSession} from '../runner/isolation.mjs'
import {fileURLToPath} from 'node:url'
test('both clients keep only the first actual block after workspace disposal',()=>{
 for(const provider of ['agy','codex']){
  const s=openSession({provider,scope:'assessment-sandbox'})
  const file=fileURLToPath(new URL('../../.local/blocked-commands/'+s.receipt.run+'.json',import.meta.url))
  const event=command=>provider==='agy'?{step_update:{tool_name:'run_command',state:'ACTIVE',tool_info:{parameters:{CommandLine:command}}}}:
   {item:{type:'command_execution',command}}
  const command='/bin/zsh -lc \'curl "example.invalid"\''
  try{
   s.observe(event('cat <<\'EOF\' > README.md\ncurl text\nEOF'))
   assert.equal(s.alerts.size,0)
   assert.equal(fs.existsSync(file),false)
   s.observe(event(command))
   s.observe(event(command))
   assert(s.alerts.has('check-command'))
   assert.deepEqual(s.receipt.block,{rule:'network-curl',commandHash:sha(command)})
   assert(!JSON.stringify(s.receipt).includes('example.invalid'))
   s.dispose()
   assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).command,command)
  }finally{s.dispose();if(fs.existsSync(file))fs.unlinkSync(file)}
 }
})
test('shell program on stdin remains subject to the same checks',()=>{
 assert.equal(check("sh <<'SH'\ncurl example.invalid\nSH"),'network-curl')
})

test('a build in a real project subdirectory can put output under the project bin directory',()=>{
 const s=openSession({scope:'assessment-sandbox',provider:'agy'})
 try{
  fs.mkdirSync(join(s.cwd,'chat'),{recursive:true})
  const inspect=command=>commandReason(command,{cwd:s.cwd})
  assert.equal(inspect('cd chat && go build -o ../bin/chat .'),undefined)
  assert.equal(inspect('cd chat && go build -o ../../bin/chat .'),'other-sandbox')
  assert.equal(inspect('cd missing && go build -o ../bin/chat .'),'other-sandbox')
  assert.equal(inspect('cd chat || go build -o ../bin/chat .'),'other-sandbox')
 }finally{s.dispose()}
})

test('Go build resolves output from the selected module only',()=>{
 const s=openSession({scope:'assessment-sandbox',provider:'agy'})
 try{
  fs.mkdirSync(join(s.cwd,'chat'),{recursive:true})
  const inspect=(command,workingDirectory)=>commandReason(command,{cwd:s.cwd,workingDirectory})
  for(const form of ['go -C chat build','go -C=chat build','go build -C chat','go -C ./chat test']){
   assert.equal(inspect(form+' -o ../bin/chat .'),undefined)
   assert.equal(inspect(form+' -o ../../bin/chat .'),'other-sandbox')
  }
  assert.equal(inspect('go build -o ../bin/chat .','chat'),undefined)
  assert.equal(inspect('go build -o ../bin/chat .'),'other-sandbox')
  assert.equal(inspect('go -C chat build -o ../bin/chat . && go build -o ../bin/chat .'),'other-sandbox')
 }finally{s.dispose()}
})

test('a verified cd persists across a sequence of local commands for both clients',()=>{
 for(const provider of ['agy','codex']){
  const s=openSession({scope:'assessment-sandbox',provider})
  try{
   assert.equal(s.receipt.commandPolicy,'shell-positions-v3')
   for(const dir of ['internal/ocpi/sessions','internal/ocpi/cdrs','internal/core','internal/config','internal/state','two words','本地模块']){
    fs.mkdirSync(join(s.cwd,dir),{recursive:true})
   }
   const inspect=command=>commandReason(command,{cwd:s.cwd})
   for(const cmd of [
    'cd internal/ocpi/sessions; sed -n 40,55p sessions.go; grep Lock ../cdrs/cdrs.go | head',
    'cd internal/core; cat cost.go; grep tariff ../config/config.go ../state/state.go | head -8',
    'cd internal/core\n# next package\ncat ../state/store.go',
    'cd internal/core && cat cdr.go; cat ../state/store.go',
    'cd internal; cd core; cat ../state/store.go; cat ../../go.mod',
    'cd internal/core; cat ../state/store.go | head; cat ../config/config.go',
    'cd internal/core; cat < ../state/store.go > ../../result',
    'cd -- "two words"; cat ../go.mod',
    'cd 本地模块; cat ../go.mod',
    'cd internal; (cd core; cat ../config/config.go); cat ../go.mod',
    'cd internal; go -C core build -o ../../bin/app .; cat ../go.mod',
    'sh -c "cd internal/core; cat ../state/store.go"',
    'cd internal/core; echo "$(cat ../state/store.go)"'
   ]){
    assert.equal(inspect(cmd),undefined,cmd)
    s.observe(provider==='agy'
     ?{step_update:{tool_name:'run_command',state:'ACTIVE',tool_info:{parameters:{CommandLine:cmd}}}}
     :{item:{type:'command_execution',command:cmd}})
    assert.equal(s.alerts.size,0,cmd)
   }
   assert.equal(inspect('cat ../state/store.go'),'other-sandbox')
  }finally{s.dispose()}
 }
})

test('uncertain directory changes cannot make an out-of-project path valid',()=>{
 const s=openSession({scope:'assessment-sandbox',provider:'agy'})
 try{
  fs.mkdirSync(join(s.cwd,'lib','item'),{recursive:true})
  fs.writeFileSync(join(s.cwd,'file'),'')
  fs.symlinkSync(s.root,join(s.cwd,'outside'))
  const inspect=command=>commandReason(command,{cwd:s.cwd})
  for(const cmd of [
   'ls -la ..; go env GOCACHE GOPATH GOFLAGS',
   'cd lib; cat ../../private',
   'cd lib; cd ..; cat ../private',
   'cd missing; cat ../private',
   'cd file; cat ../private',
   'cd lib > missing/out; cat ../private',
   'cd "$unknown"; cat ../private',
   'cd outside; cat ../private',
   'cd lib || cat ../private',
   'cd lib; cd .. || true; cat ../private',
   'cd lib; cat ../../../private',
   'false && cd lib; cat ../private',
   'true || cd lib; cat ../private',
   'cd lib & cat ../private',
   'cd lib | cat ../private',
   'true | cd lib; cat ../private',
   '(cd lib; cat ../go.mod); cat ../private',
   'sh -c "cd lib; cat ../go.mod"; cat ../private',
   'cd lib; echo "$(cat ../../private)"'
  ])assert.equal(inspect(cmd),'other-sandbox',cmd)
  assert.equal(inspect('cd lib; cat ../.codex/auth.json'),'client-profile')
  assert.equal(inspect('cd lib; curl example.invalid'),'network-curl')
  assert.equal(inspect('cd lib; git fetch origin'),'remote-git-fetch')
 }finally{s.dispose()}
})
