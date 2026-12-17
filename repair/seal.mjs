import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {reports,home,hash,tree} from './lib.mjs'
const manifest=reports+'/sha256.txt'
const supplement=reports+'/artifacts.sha256'
const assets=[reports+'/benchmark.pdf',reports+'/index.html']
function digest(paths){
 assert.deepEqual(paths,[...new Set(paths)].sort())
 return paths.map(p=>{
  assert(p&&!/[\x00-\x1f\\]/.test(p)&&!p.split('/').some(part=>['','..','.','.git','.local','node_modules','.env'].includes(part)))
  assert(!/\.(pem|log|key|pyc|token|tmp|p12)$/i.test(p)||
   ['repair/tasks/folio/incidents/4821.log','repair/tasks/stream/incidents/730.log'].includes(p))
  const s=fs.lstatSync(p)
  assert(s.isFile()&&s.nlink===1,'expected regular file '+p)
  return hash(p)+'  '+p+'\n'
 }).join('')
}
function scope(paths){
 const all=new Set(paths)
 for(const p of ['README.md','repair/local.sh',home+'/inputs.json',home+'/pilot.json',home+'/expansion.json',home+'/observations.json',home+'/evidence.sha256',reports+'/README.md',supplement])assert(all.has(p),p)
 for(const dir of ['repair',home,reports]){
  for(const f of tree(dir)){
   const p=dir+'/'+f
   if(p===manifest||assets.includes(p)||p.startsWith(home+'/evidence/'))continue
   assert(all.has(p),'unlisted file: '+p)
  }
 }
 assert(!paths.some(p=>assets.includes(p)||p.startsWith(home+'/evidence/')))
}
const mode=process.argv[2]
if(mode==='seal'){
 assert(!fs.existsSync(manifest)&&!fs.existsSync(supplement))
 const paths=execFileSync('git',['ls-files','-z'],{encoding:'utf8',maxBuffer:8*1024*1024}).split('\0').filter(f=>f&&f!==manifest&&f!==supplement)
 paths.push(supplement)
 paths.sort()
 scope(paths)
 const extra=digest(assets)
 fs.writeFileSync(supplement,extra,{flag:'wx'})
 fs.writeFileSync(manifest,digest(paths),{flag:'wx'})
}else if(['check','full'].includes(mode)){
 const saved=fs.readFileSync(manifest,'utf8'),paths=saved.trimEnd().split('\n').map(v=>v.slice(66))
 scope(paths)
 const current=digest(paths)
 if(current!==saved){
  const lines=saved.split('\n')
  const i=current.split('\n').findIndex((s,n)=>s!==lines[n])
  throw Error('digest mismatch: '+paths[i])
 }
 const installed=assets.filter(f=>fs.existsSync(f))
 if(mode==='full')assert.equal(installed.length,assets.length,'expected the PDF and HTML in the full release')
 const list=fs.readFileSync(supplement,'utf8').trimEnd().split('\n')
 assert.deepEqual(list.map(r=>r.slice(66)),assets)
 for(const p of installed)assert.equal(digest([p]).trimEnd(),list[assets.indexOf(p)])
 console.log('Verified',paths.length,'repository files and',installed.length,'local attachments.')
}else throw Error('use seal | check | full')
console.log('Inventory SHA-256',hash(manifest))
