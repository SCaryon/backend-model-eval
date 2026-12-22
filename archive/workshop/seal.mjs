// Git is needed only to freeze a release. Checks work in unpacked ZIPs.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {report,root,raw,hash,tree,txt,tag} from './common.mjs'

const file=report+'/sha256.txt',supplement=report+'/artifacts.sha256'
const assets=[report+'/benchmark.pdf',report+'/index.html']
const incidents=['lab/desk/incidents/shift.log','repair/tasks/folio/incidents/4821.log','repair/tasks/stream/incidents/730.log']
function digest(paths){
 assert.deepEqual(paths,[...new Set(paths)].sort())
 return paths.map(p=>{
  assert(p&&!/[\x00-\x1f\\]/.test(p)&&!p.split('/').some(s=>['','..','.','.git','.local','node_modules','.env'].includes(s)))
  assert(!/\.(pem|log|key|pyc|token|tmp|p12)$/i.test(p)||incidents.includes(p),p)
  const s=fs.lstatSync(p)
  assert(s.isFile()&&s.nlink===1,'expected regular file '+p)
  return hash(p)+'  '+p+'\n'
 }).join('')
}
function scope(paths){
 const all=new Set(paths)
 for(const p of ['README.md','workshop/local.sh','workshop/README.md','history/v1.5.0-sources.json.gz',root+'/inputs.json',
  root+'/pilot.json',root+'/decision.json',root+'/expansion.json',root+'/examples.json',root+'/controls.json',root+'/index.json',root+'/evidence.sha256',
  root+'/supplement-plan.json',root+'/supplement.json',root+'/relay-plan.json',root+'/relay.json',
  report+'/recovery.csv',report+'/README.md',report+'/comparison.csv',
  report+'/trials.csv',report+'/tests.csv',report+'/pairs.csv',report+'/supplement.csv',supplement])assert(all.has(p),p)
 for(const dir of ['workshop',root,report]){
  for(const name of tree(dir)){
   const p=dir+'/'+name
   if(p===file||assets.includes(p)||p.startsWith(raw+'/'))continue
   assert(all.has(p),'unlisted file: '+p)
  }
 }
 assert(!paths.some(p=>p===file||assets.includes(p)||p.startsWith(raw+'/')))
}
const mode=process.argv[2]
if(mode==='seal'){
 assert(!fs.existsSync(file)&&!fs.existsSync(supplement),'release already sealed')
 const paths=execFileSync('git',['ls-files','-z'],{encoding:'utf8',maxBuffer:8*1024*1024}).split('\0').filter(p=>p&&p!==file&&p!==supplement)
 paths.push(supplement)
 paths.sort()
 scope(paths)
 const extra=digest(assets)
 digest(paths.filter(p=>p!==supplement))
 fs.writeFileSync(supplement,extra,{flag:'wx'})
 fs.writeFileSync(file,digest(paths),{flag:'wx'})
}else if(['check','full'].includes(mode)){
 const saved=txt(file),lines=saved.trimEnd().split('\n'),paths=lines.map(s=>s.slice(66))
 scope(paths)
 const current=digest(paths)
 if(current!==saved){
  const i=current.split('\n').findIndex((s,n)=>s!==lines[n])
  throw Error('digest mismatch: '+(paths[i]??file))
 }
 const installed=assets.filter(f=>fs.existsSync(f))
 if(mode==='full')assert.equal(installed.length,assets.length,'完整复算需要发布页的 backend-model-eval-'+tag+'.zip，含 PDF、HTML 和原始记录')
 const extra=txt(supplement).trimEnd().split('\n')
 assert.deepEqual(extra.map(s=>s.slice(66)),assets)
 for(const p of installed)assert.equal(digest([p]).trimEnd(),extra[assets.indexOf(p)],p)
 console.log('Verified',paths.length,tag,'files and',installed.length,'local attachments.')
}else throw Error('use seal | check | full')
console.log('Inventory SHA-256',hash(file))
