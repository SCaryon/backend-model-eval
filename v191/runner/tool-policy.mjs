// The same predicates run before an agy tool call and on the client's event stream.
// Arguments are data only. Never interpolate a proposed command into the hook command.
import fs from 'node:fs'
import {dirname,isAbsolute,join,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {commandReason,recordBlock} from './command-guard.mjs'
import {main,sha} from './lib.mjs'

const forbidden=/web_search|search_web|knowledge|memor(?:y|ies)|mcp|browser|read_url|execute_url|subagent|search_marketplace|run_workflow|conversation_transcript/i
const readOnlyTools=/^(?:read_file|view_file|view_file_outline|view_code_item|list_dir|find_by_name|grep_search)$/i
const inside=(p,root)=>p===root||p.startsWith(root+sep)
const ownId=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
const here=fileURLToPath(import.meta.url)
const privateDir=fileURLToPath(new URL('../../.local/blocked-commands/',import.meta.url))
export const gatePolicy='tool-denial-v1'

function realTarget(path){
 // Include the first existing ancestor for a not-yet-created file under a symlink.
 let part=path
 while(true){
  try{
   fs.lstatSync(part)
   try{return join(fs.realpathSync(part),path.slice(part.length))}
   catch{return null}
  }catch(e){
   if(e.code!=='ENOENT'||dirname(part)===part)return null
   part=dirname(part)
  }
 }
}

export function toolPolicy({provider,root,conversationId}){
 const cwd=join(root,'project'),tmp=join(root,'tmp')
 const runtime=[tmp,join(root,'go'),join(root,'go-cache'),join(root,'home','.cache')]
 const base=join(root,'home','.gemini','evaluation','brain')
 let conversation=conversationId
 function scratch(target,readOutput=false){
  if(provider!=='agy'||!isAbsolute(target)||target.split(sep).includes('..'))return false
  const path=resolve(target)
  if(!path.startsWith(base+sep))return false
  const [id,area,...rest]=path.slice(base.length+1).split(sep)
  if(!ownId.test(id)||conversation&&id!==conversation)return false
  const output=readOutput&&area==='.system_generated'&&(
   rest.length===2&&rest[0]==='tasks'&&/^task-[0-9]+\.log$/.test(rest[1])||
   rest.length===3&&rest[0]==='steps'&&/^\d+$/.test(rest[1])&&rest[2]==='output.txt')
  if(area!=='scratch'&&!output)return false
  if(rest.some(s=>s==='.gemini'||s==='.codex')||realTarget(path)!==path)return false
  conversation=id
  return true
 }
 return (tool,p={},command=p.CommandLine)=>{
  if(forbidden.test(tool))return {tool,rule:'disallowed-tool'}
  if(p.BypassSandbox===true)return {tool,rule:'unsandboxed'}
  const goDir=join(root,'go')
  for(const field of ['File','Path','Directory','Cwd','TargetFile']){
   if(typeof p[field]!=='string')continue
   const literal=resolve(cwd,p[field]),actual=realTarget(literal)
   if(actual&&[cwd,tmp].some(dir=>inside(literal,dir)&&inside(actual,dir)))continue
   if(actual&&readOnlyTools.test(tool)&&field!=='TargetFile'&&inside(literal,goDir)&&inside(actual,goDir))continue
   if(scratch(p[field],tool==='read_file'&&(field==='File'||field==='Path')))continue
   return {tool,field,path:p[field],rule:'outside-project'}
  }
  if(typeof command==='string'){
   const rule=commandReason(command,{cwd,scratch,runtime,workingDirectory:typeof p.Cwd==='string'?p.Cwd:undefined})
   if(rule)return {tool,rule,command}
  }
 }
}

export function rejectionText(rule){
 if(rule==='client-profile')return '此操作未执行。不能访问客户端配置或历史记录。请在本题项目内继续，读取本次工具输出请用 read_file。'
 if(rule==='other-sandbox'||rule==='outside-project')return '此操作未执行。路径超出了本题工作目录。请检查当前目录，改用项目内路径继续。'
 if(rule.startsWith('network-')||rule.startsWith('remote-git-'))return '此操作未执行。评测不允许外部网络请求，请使用项目内文件和离线测试继续。'
 return '此操作未执行。该工具或运行方式不在本题允许范围，请改用沙箱内的本地操作继续。'
}

export function fingerprint({rule,tool,field,path,command}){
 return sha(JSON.stringify([rule,tool,field,path,command]))
}

// agy 1.6.3 can shorten a long CommandLine to 512 characters and a single
// ellipsis in step_update. Derive the preview only from an actual hook denial.
function denialProof(block){
 const proof={rule:block.rule,digest:fingerprint(block)}
 if(block.tool==='run_command'&&typeof block.command==='string'&&block.command.length>512){
  const chars=Array.from(block.command)
  if(chars.length>512){
   const command=chars.slice(0,512).join('')+'…'
   proof.previewDigest=fingerprint({...block,command})
  }
 }
 return proof
}

const quote=s=>"'"+s.replaceAll("'","'\\''")+"'"
const failClosed=JSON.stringify({decision:'deny',reason:'本次操作未执行，工具检查暂不可用。请检查参数后重试。'})
export function installGate(root,run){
 const dir=join(root,'home','.gemini','config')
 fs.mkdirSync(dir,{recursive:true,mode:0o700})
 if(fs.realpathSync(dir)!==dir)throw Error('unsafe hook directory')
 const target=join(dir,'hooks.json')
 // A failing user hook would normally be ignored. Convert launch failures to an
 // explicit rejection as well. No shell input ever comes from the tool payload.
 const exec=[process.execPath,here,root,run].map(quote).join(' ')
 const command='result=$('+exec+') && [ -n "$result" ] && printf "%s\\n" "$result" || printf "%s\\n" '+quote(failClosed)
 const config={benchmark:{enabled:true,PreToolUse:[{matcher:'*',hooks:[{type:'command',command,timeout:10}]}]}}
 const text=JSON.stringify(config)
 fs.writeFileSync(target,text,{mode:0o600,flag:'wx'})
 return {target,digest:sha(text)}
}

function proofPath(run){
 if(!ownId.test(run))throw Error('invalid run id')
 return join(privateDir,run+'.denied.jsonl')
}
export function deniedCalls(run){
 const file=proofPath(run)
 if(!fs.existsSync(file))return []
 const st=fs.lstatSync(file)
 if(!st.isFile()||st.uid!==process.getuid()||(st.mode&0o077)||st.nlink!==1)throw Error('invalid rejection log')
 const records=fs.readFileSync(file,'utf8').trim().split('\n').map(line=>JSON.parse(line))
 const valid=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)
 if(records.some(r=>typeof r.rule!=='string'||!valid(r.digest)||
    (r.previewDigest!==undefined&&!valid(r.previewDigest))))throw Error('invalid rejection log')
 return records
}

function preflight(input,root,run){
 if(!isAbsolute(root)||!ownId.test(run)||fs.realpathSync(root)!==root)throw Error('invalid session')
 const {name,args}=input.toolCall
 if(typeof name!=='string'||!args||typeof args!=='object'||Array.isArray(args))throw Error('invalid tool')
 if(name==='run_command'&&typeof args.CommandLine!=='string')throw Error('invalid command')
 const violation=toolPolicy({provider:'agy',root,conversationId:input.conversationId})(name,args)
 if(!violation)return {}
 const rejection={decision:'deny',reason:rejectionText(violation.rule)}
 try{
  try{recordBlock({provider:'agy',run},violation)}
  catch(e){if(e.code!=='EEXIST')throw e}
  const proof=JSON.stringify(denialProof(violation))
  const flags=fs.constants.O_WRONLY|fs.constants.O_APPEND|fs.constants.O_CREAT|fs.constants.O_NOFOLLOW
  fs.writeFileSync(proofPath(run),proof+'\n',{flag:flags,mode:0o600})
 }catch{ /* Failure to log must never authorize the rejected tool call. */ }
 return rejection
}
if(main(import.meta)){
 try{process.stdout.write(JSON.stringify(preflight(JSON.parse(fs.readFileSync(0,'utf8')),process.argv[2],process.argv[3])))}
 catch{process.stdout.write(failClosed)}
}
