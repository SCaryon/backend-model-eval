// One explicitly requested blind review. No candidate development or public leaderboard writes.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {dirname,join,relative,resolve,isAbsolute} from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync,spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {openSession,agyFlags} from '../../v191/runner/isolation.mjs'
import {hashes,hash,read,write,stamp,validPath} from '../../v191/runner/lib.mjs'

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..')
const [folder,model]=process.argv.slice(2)
assert(folder && /^gemini-[A-Za-z0-9.-]+-(high|xhigh)$/.test(model),'请明确指定 Gemini High 或 XHigh 型号')
const dir=fs.realpathSync(folder)
assert(dir.startsWith(join(root,'.local','task-review')+'/'))
const input=join(dir,'input')
const {version,files}=read(join(dir,'manifest.json'))
assert.deepEqual(hashes(input),files)
for(const item of ['agy.json','agy.md','request.json']) assert(!fs.existsSync(join(dir,item)),'本轮已有记录')
const effort=model.split('-').at(-1)
const entry=Object.keys(files).find(x=>x.endsWith('/judge/business.py'))||'judge/experiments/bench/scoring.py'
const prompt=`请先用 read_file 分别读取 prompt.txt、starter/TASK.md 和 ${entry}，再按需查阅其他文件。共用验收代码在 judge/experiments/bench/。独立评审工单与验收是否公平，列出可复现的问题、位置和影响，区分证据与推测。仅使用项目文件读取工具，禁止命令、记忆、历史、外部搜索及其他助手。简洁作答。`
const exe=execFileSync('python3',['-B','-c','import providers; print(providers.program("agy"))'],
  {cwd:join(root,'experiments/bench'),encoding:'utf8'}).trim()
const sess=openSession({provider:'agy',scope:'assessment-review'})
try {
  const {cwd,env,receipt}=sess
  // The client's autoupdate cannot swap this round's executable.
  const copy=join(sess.root,'antigravity')
  fs.copyFileSync(exe,copy,fs.constants.COPYFILE_EXCL)
  fs.chmodSync(copy,0o500)
  const clientHash=hash(copy)
  sess.authenticate(copy)
  assert(receipt.emptyHistory)
  fs.mkdirSync(cwd,{mode:0o700})
  for(const name of Object.keys(files)){
    const dst=join(cwd,validPath(name))
    fs.mkdirSync(dirname(dst),{recursive:true,mode:0o700})
    fs.copyFileSync(join(input,name),dst,fs.constants.COPYFILE_EXCL)
    fs.chmodSync(dst,0o400)
  }
  assert.deepEqual(hashes(cwd),files)
  const request={version,model,effort,session:receipt.run,emptyHistory:receipt.emptyHistory,
    clientHash,started:stamp(),prompt}
  write(join(dir,'request.json'),request)
  const args=agyFlags({model,effort},prompt,{log:sess.log,review:true,minutes:28})
  const child=sess.attach(spawn(copy,args,{cwd,env,detached:true,stdio:['ignore','pipe','ignore']}))
  const done=new Promise(resolve=>{
    child.on('error',()=>resolve(1))
    child.on('close',code=>resolve(code??1))
  })
  const observed=new Set(),seen=new Set(),pending=new Map()
  function paths(value){
    if(!value)return []
    if(typeof value==='object')return Object.values(value).flatMap(paths)
    if(typeof value!=='string')return []
    if(value.startsWith('[')||value.startsWith('{')){
      try{return paths(JSON.parse(value))}catch{return []}
    }
    const abs=resolve(cwd,value)
    const rel=relative(cwd,abs)
    if(Object.hasOwn(files,rel))return [rel]
    if(abs.startsWith('/var/')&&cwd.startsWith('/private/var/')){
      const apple=relative(cwd,'/private'+abs)
      if(Object.hasOwn(files,apple))return [apple]
    }
    return []
  }
  let status='',answer=''
  for await (const line of createInterface({input:child.stdout})){
    if(!line.trim()) continue
    const event=JSON.parse(line)
    sess.observe(event)
    const step=event.step_update
    for(const item of [event.init?.model,event.model,event.result?.model,step?.model]){
      if(item) observed.add(item)
    }
    const id=step?.step_id??step?.tool_info?.id??step?.id
    if(step?.tool_name && id!=null && step.state==='ACTIVE')
      pending.set(id,paths(step.tool_info?.parameters))
    if(step?.tool_name && step.state==='DONE'){
      assert(['read_file','list_dir','grep_search','find_by_name','view_file','view_file_outline',
        'list_directory','search_files','search_in_files','list_files','grep','glob',
        'read_multiple_files','search_code','view_code_item'].includes(step.tool_name),'非只读操作')
      const names=new Set([...paths(step.tool_info?.parameters),...(id==null?[]:pending.get(id)||[])])
      if(id!=null)pending.delete(id)
      if(!step.tool_info?.error&&!step.error&&['read_file','view_file','read_multiple_files','view_code_item'].includes(step.tool_name)){
        for(const name of names)seen.add(name)
      }
      fs.appendFileSync(join(dir,'reads.jsonl'),JSON.stringify({tool:step.tool_name,paths:[...names]})+'\n',{mode:0o600})
    }
    if(event.result){
      status=event.result.status
      answer=event.result.response||event.result.text||''
    }
  }
  const code=await done
  const alerts=sess.finish()
  if(answer.trim())fs.writeFileSync(join(dir,'returned.md'),answer.replaceAll(cwd+'/','').replaceAll(sess.root,'[临时目录]'),{mode:0o600,flag:'wx'})
  write(join(dir,'completion.json'),{status,code,observed:[...observed],alerts,read:[...seen]})
  assert(code===0 && status==='SUCCESS' && answer.trim() && !alerts.length,'评审未完成')
  assert.deepEqual([...observed],[model],'实际评审型号不符')
  assert(['prompt.txt','starter/TASK.md',entry].every(p=>seen.has(p)),
    '读取记录未覆盖实际发题文字、仓库和裁判')
  assert.deepEqual(hashes(cwd),files)
  assert.deepEqual(hashes(input),files)
  assert.equal(hash(copy),clientHash)
  const report=join(dir,'agy.md')
  fs.writeFileSync(report,answer.replaceAll(cwd+'/','').replaceAll(sess.root,'[临时目录]'),
    {mode:0o600,flag:'wx'})
  write(join(dir,'agy.json'),{...request,ended:stamp(),status,alerts,unchanged:true,
    reportSha256:hash(report),read:[...seen]})
  console.log('只读评审完成',model,seen.size,'files')
} finally {
  sess.dispose()
}
