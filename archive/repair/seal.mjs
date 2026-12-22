import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {reports,home,hash,tree,read,sha} from './lib.mjs'
const manifest=reports+'/sha256.txt'
const supplement=reports+'/artifacts.sha256'
const assets=[reports+'/benchmark.pdf',reports+'/index.html']
function digest(paths,originals={}){
 assert.deepEqual(paths,[...new Set(paths)].sort())
 return paths.map(p=>{
  assert(p&&!/[\x00-\x1f\\]/.test(p)&&!p.split('/').some(part=>['','..','.','.git','.local','node_modules','.env'].includes(part)))
  assert(!/\.(pem|log|key|pyc|token|tmp|p12)$/i.test(p)||
   ['repair/tasks/folio/incidents/4821.log','repair/tasks/stream/incidents/730.log'].includes(p))
  const s=fs.lstatSync(p)
  assert(s.isFile()&&s.nlink===1,'expected regular file '+p)
  const h=Object.hasOwn(originals,p)?sha(originals[p]):hash(p)
  return h+'  '+p+'\n'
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
 // v1.5.0 adds the new report to the main README. Check the v1.4.0
 // README and this historical verifier at their original bytes.
 assert.equal(hash(manifest),'ba5d0e7deb2cc75e33031e42a0696ab0bcb67ec9c2dd542979a278d4dc4c64dc')
 const originals=read('history/v1.4.0-sources.json.gz')
 assert.deepEqual(Object.keys(originals),['README.md','repair/seal.mjs'])
 const current=digest(paths,originals)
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
 console.log('Verified',paths.length,'v1.4.0 files including two archived originals and',installed.length,'local attachments.')
}else throw Error('use seal | check | full')
console.log('Inventory SHA-256',hash(manifest))
