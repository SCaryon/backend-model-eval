// Supplemental event checks for benchmark sandboxes. Never evaluate submitted text.
// The client's filesystem/network sandbox remains in force independently.
import {basename,resolve,sep} from 'node:path'
import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import {sha,stamp} from './lib.mjs'

const shells=new Set(['sh','bash','dash','zsh','ksh'])
const network=new Set(['curl','wget','ssh'])
const gitRemote=new Set(['clone','fetch','pull','push','ls-remote'])
const wrappers=new Set(['env','command','exec','time','nice','nohup','builtin','xargs'])
const literalOutput=new Set(['printf','echo',':','true','false'])
const assign=/^[A-Za-z_][A-Za-z0-9_]*=/
const contains=(dir,p)=>p===dir||p.startsWith(dir+sep)
const canonical=p=>p.replace(/^\/private\/(var|tmp)(?=\/|$)/,'/$1')
export const commandPolicy='shell-positions-v3'

// Read source once. Quotes, here-documents and comments are data. Command
// substitutions, pipelines and nested shell programs have their own command heads.
function commands(text,check,subshell) {
 let i=0,word='',started=false,quoted='',escaped=false,literal=false,redirect='',docs=[]
 let args=[],files=[]
 const add=()=>{
  if(!started)return
  if(redirect.startsWith('<<')&&redirect!=='<<<')docs.push({end:word,tabs:redirect==='<<-',expand:!literal})
  else if(redirect&&redirect!=='<<<')files.push(word)
  else if(!redirect)args.push(word)
  redirect='';word='';started=literal=false
 }
 const flush=(separator='')=>{
  add()
  // An interpreter can execute a script supplied as its standard input.
  const exec=args.find(a=>!assign.test(a)&&!wrappers.has(basename(a)))
  if(exec&&shells.has(basename(exec)))for(const doc of docs)doc.script=true
  check(args,files,separator);args=[];files=[];redirect=''
 }
 function substitutions(s) {
  for(let n=0;n<s.length;n++){
   if(s[n]==='\\'){n++;continue}
   if(s[n]==='$'&&s[n+1]==='('||s[n]==='`') {
    const end=expansion(s,n)
    n=end-1
   }
  }
 }
 function expansion(s,at){
  const tick=s[at]==='`',start=at+(tick?1:2)
  let n=start,depth=1,q=''
  for(;n<s.length;n++){
   const c=s[n]
   if(c==='\\'&&q!=="'"){n++;continue}
   if(tick){if(c==='`')break;continue}
   if(q){if(c===q)q='';continue}
   if(c==='"'||c==="'"){q=c;continue}
   if(c==='(')depth++
   if(c===')'&&!--depth)break
  }
  subshell(s.slice(start,n))
  return Math.min(n+1,s.length)
 }
 while(i<text.length){
  const c=text[i++]
  if(escaped){escaped=false;if(c!=='\n'){word+=c;started=true}continue}
  if(c==='\\'&&quoted!=="'"){escaped=true;literal=true;continue}
  if(c===quoted){quoted='';continue}
  if(quoted!=="'"&&(c==='`'||c==='$'&&text[i]==='(')){
   i=expansion(text,i-1);word+='?';started=true;continue
  }
  if(quoted){word+=c;continue}
  if(c==="'"||c==='"'){quoted=c;started=literal=true;continue}
  if(c==='#'&&!started){while(i<text.length&&text[i]!=='\n')i++;continue}
  if(c==='<'||c==='>'){
   if(/^\d+$/.test(word)&&!literal){word='';started=false}
   add();redirect=c
   if(text[i]===c)redirect+=text[i++]
   if(redirect==='<<'&&['-','<'].includes(text[i]))redirect+=text[i++]
   continue
  }
  if(';&|()\n'.includes(c)){
   const op=(c==='&'||c==='|')&&text[i]===c?c+text[i++]:c
   flush(op)
   if(c==='\n'&&docs.length){
    for(const doc of docs){
     const start=i
     while(i<text.length){
      const pos=i
      const end=text.indexOf('\n',i)
      i=end===-1?text.length:end+1
      const line=text.slice(pos,end===-1?i:end)
      if((doc.tabs?line.replace(/^\t+/,''):line)===doc.end){
       if(doc.script)subshell(text.slice(start,pos))
       else if(doc.expand)substitutions(text.slice(start,pos))
       break
      }
     }
    }
    docs=[]
   }
   continue
  }
  if(/\s/.test(c)){add();continue}
  word+=c;started=true
 }
 flush()
}

function pathRule(value,cwd,allowed,scratch){
 if(!value)return
 const path=value.replace(/^[^=\s]+=|^@/,'')
 if(scratch?.(path))return
 if(/(?:^|\/)\.(?:gemini|codex)(?:\/|$)/.test(path))return 'client-profile'
 if(!path.includes('/')&&!path.includes('..'))return
 const normalized=canonical(resolve(cwd,path))
 if(allowed.some(p=>contains(p,normalized)))return
 if(!path.startsWith('/')&&path.split('/').includes('..'))return 'other-sandbox'
 if(/\/assessment-[^/]+(?:\/|$)/.test(normalized))return 'other-sandbox'
}

function buildDirectory(base,location,allowed){
 if(!location||location==='-'||!/^[\p{L}\p{N}._ /-]+$/u.test(location))return
 try{
  const literal=resolve(base,location)
  const directory=fs.realpathSync(literal)
  if(canonical(literal)!==canonical(directory))return
  if(!fs.statSync(directory).isDirectory()||!allowed.some(p=>contains(p,canonical(directory))))return
  fs.accessSync(directory,fs.constants.X_OK)
  return directory
 }catch{ /* Leave unresolved locations subject to the regular checks. */ }
}
export function commandReason(command,{cwd,runtime=[],scratch,workingDirectory}){
 const allowed=[cwd,...runtime].map(canonical)
 let reason
 const scan=(s,depth=0,start=cwd)=>{
  if(reason)return
  if(depth>12){reason='shell-depth';return}
  // Only a verified, unconditional cd can persist across a command list.
  // An && success path can also have a temporary working directory.
  let working=start,stable=start,previous=''
  const parents=[]
  const nested=t=>scan(t,depth+1,working)
  commands(s,(args,files,separator)=>{
   if(reason)return
   const base=working, incoming=previous
   if(separator==='\n'&&!args.length&&!files.length)return
   previous=separator
   if(separator==='('){
    parents.push({working,stable})
    stable=working
   }else if(separator===')'){
    const parent=parents.pop()
    working=parent?.working??start
    stable=parent?.stable??start
   }else if(separator!=='&&'&&separator!=='|'){
    working=stable
   }
   for(const file of files)if((reason=pathRule(file,base,allowed,scratch)))return
   let j=0
   while(j<args.length){
    if(['if','then','elif','else','while','until','do','{','!'].includes(args[j])||assign.test(args[j])){j++;continue}
    const name=basename(args[j++])
    if(wrappers.has(name)){
     if(name==='command'&&['-v','-V'].includes(args[j]))return
     while(args[j]?.startsWith('-')){
      const opt=args[j++]
      if(opt==='--')break
      if(['-u','-C','--chdir','--unset','-n','-I','-P','-a'].includes(opt))j++
     }
     continue
    }
    if(network.has(name)){reason='network-'+name;return}
    if(name==='git'){
     let k=j
     while(args[k]?.startsWith('-')){
      const flag=args[k++]
      if(['-C','-c','--git-dir','--work-tree','--namespace','--config-env'].includes(flag))k++
     }
     if(gitRemote.has(args[k])){reason='remote-git-'+args[k];return}
    }
    if(shells.has(name)){
     for(let k=j;k<args.length&&args[k].startsWith('-');k++){
      if(/^-[a-zA-Z]*c[a-zA-Z]*$/.test(args[k])){if(args[k+1])nested(args[k+1]);return}
     }
    }
    if(name==='eval'){nested(args.slice(j).join(' '));return}
    if(literalOutput.has(name))return
    // The Go tool applies -C before resolving build outputs and input files.
    let argumentBase=base, first=j-1
    if(name==='go'){
     const option=['build','test','run','list','vet','install'].includes(args[j])?j+1:j
     if(args[option]==='-C'||args[option]?.startsWith('-C=')){
      const location=args[option]==='-C'?args[option+1]:args[option].slice(3)
      for(const value of [args[j-1],location])if((reason=pathRule(value,base,allowed,scratch)))return
      const directory=buildDirectory(base,location,allowed)
      if(directory){
       argumentBase=directory
       first=option+(args[option]==='-C'?2:1)
      }
     }
    }
    for(const arg of args.slice(first))if((reason=pathRule(arg,argumentBase,allowed,scratch)))return
    if(args[0]==='cd'&&j===1&&incoming!=='|'&&separator==='||'){
     // Only the failure arm sees the old directory. After that the cd
     // could also have succeeded, so a relative path is no longer certain.
     working=base
     stable=cwd
    }else if(args[0]==='cd'&&j===1&&incoming!=='|'&&['&&',';','\n'].includes(separator)){
     const location=args[1]==='--'?args[2]:args[1]
     const simple=!files.length&&args.length===(args[1]==='--'?3:2)
     const target=simple&&buildDirectory(base,location,allowed)
     // A conditional cd may be skipped. Do not carry its effect beyond
     // the success branch, or assume that an unresolved directory exists.
     const conditional=incoming==='&&'||incoming==='||'
     stable=conditional?cwd:target||cwd
     working=separator==='&&'&&target?target:stable
    }
    return
   }
  },nested)
 }
 const start=buildDirectory(cwd,workingDirectory,allowed)||cwd
 scan(command,0,start)
 return reason
}

// Keep unmodified evidence away from both the candidate and the published results.
// Only the run id, reason and digest are needed to correlate a private record.
const privateRoot=fileURLToPath(new URL('../../.local/blocked-commands',import.meta.url))
export function recordBlock(receipt,{rule,command,tool,field,path},dir=privateRoot){
 if(!/^[0-9a-f-]{36}$/.test(receipt.run))throw Error('invalid run id')
 fs.mkdirSync(dir,{recursive:true,mode:0o700})
 const st=fs.lstatSync(dir)
 if(!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o077)||fs.realpathSync(dir)!==dir)throw Error('unsafe evidence directory')
 const commandHash=typeof command==='string'?sha(command):undefined
 const info={at:stamp(),provider:receipt.provider,run:receipt.run,rule,tool,field,path,command,commandHash}
 const file=resolve(dir,receipt.run+'.json')
 fs.writeFileSync(file,JSON.stringify(info)+'\n',{mode:0o600,flag:'wx'})
 return {rule,commandHash}
}
