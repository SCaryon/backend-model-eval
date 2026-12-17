// Inventory of the frozen v1.3.0 project, raw observations and derived reports.
// The archive SHA256SUMS also covers the inventory itself.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import {hash,tree,read} from './lib.mjs'
const manifest='reports/field-130/sha256.txt'
const [mode]=process.argv.slice(2)
const keys=['field','runs/field-controls','runs/field-130','runs/field-diagnostics','reports/field-130','history']
const required=['README.md','field/local.sh','runs/field-calibration.json','runs/field-130/inputs.json','runs/field-130/pilot.json',
 'reports/field-130/summary.json','reports/field-130/index.html','reports/field-130/attempts.csv','output/pdf/后端模型评测-v1.3.0.pdf']
function validate(path){
 assert(path&&path!==manifest&&!/[\x00-\x1f\\]/.test(path)&&!path.split('/').some(s=>['','..','.'].includes(s)))
 assert(!/(^|\/)(?:\.local|\.git|tmp|node_modules|\.env|\.codex)(\/|$)/.test(path))
 assert(!/\.(?:key|pem|p12|log|pyc|token|tmp)$/i.test(path))
 const s=fs.lstatSync(path)
 assert(s.isFile()&&s.nlink===1,path)
}
function inventory(paths){
 assert.deepEqual(paths,[...new Set(paths)].sort())
 const names=new Set(paths)
 for(const f of required)assert(names.has(f),f)
 for(const k of keys)for(const f of tree(k)){
  const p=k+'/'+f
  if(p!==manifest)assert(names.has(p),'unlisted evidence or program '+p)
 }
 const summary=read('reports/field-130/summary.json')
 assert(summary.meta.phase==='all'&&summary.rows.length===114)
 assert(summary.meta.config===hash('runs/field-130/inputs.json'))
 let total=0
 const output=paths.map(path=>{
  validate(path)
  total+=fs.statSync(path).size
  return hash(path)+'  '+path+'\n'
 }).join('')
 console.log('verified',paths.length,'paths,',total,'bytes')
 return output
}
if(mode==='seal'){
 const paths=execFileSync('git',['ls-files','-z'],{encoding:'utf8',maxBuffer:16*1024*1024}).split('\0').filter(f=>f&&f!==manifest).sort()
 const data=inventory(paths)
 assert(!fs.existsSync(manifest),'inventory already exists')
 fs.writeFileSync(manifest,data,{flag:'wx'})
}else if(mode==='check'){
 const original=fs.readFileSync(manifest,'utf8')
 const paths=original.trimEnd().split('\n').map(s=>s.slice(66))
 const current=inventory(paths)
 if(current!==original){
  const parts=original.split('\n')
  const i=current.split('\n').findIndex((v,n)=>v!==parts[n])
  throw Error('missing or changed digest for '+paths[i])
 }
}else throw Error('usage: node field/seal.mjs check | seal')
console.log('inventory SHA-256',hash(manifest))
