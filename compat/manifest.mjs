import {archivedBytes,verifyArchive} from './archive.mjs'
// Build the allowlisted portable report. Never include local tools, browser profiles, caches or credentials.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join} from 'node:path'
import {hash,read} from './catalog.mjs'

const base='reports/effort-101'
const name=join(base,'sha256.txt')
const roots=['.gitignore','README.md','compat','stage1','models.mjs','models.test.mjs','go.mod','defense.go','defense_test.go','receipts.go','receipts_test.go',
 'runs/s1-101/inputs.json','runs/s1-101/gpt-6.2-astra','runs/s1-101/gpt-6.3-astra','runs/s1-101/round1','runs/s1-101/compat-final',
 ...['matrix-101','gemini-101','switch-102','shapes-101','retry-101','history-101','swap-101','retained-101'].map(s=>'runs/'+s),
 base,'output/pdf/后端模型多档实测.pdf']
const safe=path=>!path.includes('..')&&!/[\x00-\x1f\\]/.test(path)&&roots.some(r=>path===r||path.startsWith(r+'/'))&&
 !path.split('/').some(x=>x.startsWith('.')&&x!=='.gitignore')&&!/\.(tmp|pem|key|log|zip|db-journal|pyc)$/.test(path)
function inventory(){
 const list=[]
 function visit(f){
  if(f===name||f.endsWith('/.DS_Store')||f.endsWith('/__pycache__'))return
  assert(safe(f),'unexpected entry '+f)
  const st=fs.lstatSync(f)
  if(st.isDirectory())return fs.readdirSync(f).forEach(k=>visit(join(f,k)))
  assert(st.isFile()&&st.nlink===1,'unsupported link or special file '+f)
  list.push(f)
 }
 roots.forEach(visit)
 return list.sort()
}
const action=process.argv[2]
if(action==='seal'){
 const summary=read(join(base,'summary.json'))
 assert(summary.release&&summary.tally.complete===summary.tally.planned)
 assert(summary.coverage.executions===summary.coverage.databases)
 const files=inventory()
 fs.writeFileSync(name,files.map(k=>hash(k)+'  '+k+'\n').join(''),{flag:'wx'})
 console.log('Created manifest for',files.length,'files')
}else if(action==='check'){
 verifyArchive()
 const paths=new Set()
 const files=fs.readFileSync(name,'utf8').trimEnd().split('\n')
 let bytes=0
 for(const line of files){
  const sha=line.slice(0,64),path=line.slice(66)
  assert.match(sha,/^[a-f0-9]{64}$/)
  assert(line.slice(64,66)==='  '&&path!==name&&safe(path)&&!paths.has(path),'unexpected manifest entry')
  paths.add(path)
  const st=fs.lstatSync(path)
  assert(st.isFile()&&st.nlink===1)
  if((path==='README.md'||path.startsWith('compat/')) && hash(path)!==sha){
   bytes+=archivedBytes(path).length
  }else{
   bytes+=st.size
   assert.equal(hash(path),sha,'changed file '+path)
  }
 }
 assert(roots.every(r=>[...paths].some(f=>f===r||f.startsWith(r+'/'))))
 console.log('Verified',paths.size,'files and',bytes,'bytes. Manifest SHA-256',hash(name))
}else throw Error('expected seal or check')
