// The clone and the full release carry the same two independently checkable inventories.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {existsSync,lstatSync,readdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {read,hash} from './catalog.mjs'
import {source120} from './archive.mjs'

const dir='reports/effort-102'
const base=dir+'/sha256.txt', extra=dir+'/evidence.sha256'
const mode=process.argv[2]
function validate(file) {
 assert(file&&file.split('/').every(t=>t&&(!t.startsWith('.')||t==='.gitignore')))
 assert(!/[\x00-\x1f\\]/.test(file)&&!/\.(log|key|pem|pyc|tmp)$/i.test(file),file)
 const stat=lstatSync(file)
 assert(stat.isFile()&&stat.nlink===1,file)
}
function evidence(){
 const paths=[]
 function walk(f){
  const info=lstatSync(f)
  if(info.isDirectory()) {
   for(const n of readdirSync(f))if(n!=='.DS_Store')walk(join(f,n))
  } else {
   assert(/\/(?:[a-z0-9-]+\.json|store\.sqlite|(?:adapter|probe|witness_test)\.go\.txt|run\.mjs)$/.test(f),f)
   paths.push(f)
  }
 }
 for(const folder of ['review-101','shapes-102','swap-102','retained-102']){
  if(existsSync('runs/'+folder))walk('runs/'+folder)
 }
 const report=read(dir+'/summary.json')
 for(const item of report.excluded){
  assert.match(item.model,/^[a-z0-9-]+$/)
  walk('runs/matrix-102/invalid-'+item.model)
 }
 for(const m of report.models){
  if(!m.cases)continue
  assert.match(m.id,/^[a-z0-9-]+$/)
  assert.equal(m.round,'check-'+m.id)
  walk('runs/matrix-102/'+m.round)
  walk('runs/matrix-102/'+m.id+'/probes.json')
  if(m.extended)walk('runs/matrix-102/'+m.id+'/extended.json')
 }
 return paths.filter(s=>s!=='runs/swap-102/scope.json').sort()
}
function encode(files){
 assert.equal(new Set(files).size,files.length)
 return files.sort().map(f=>{validate(f);return hash(f)+'  '+f+'\n'}).join('')
}
function check(name) {
 if(name===base)assert.equal(hash(base),'e7e7f8f547e048b6f5c205e97509579328582c4e9751681d062e89ab45fc57c6')
 const original=readFileSync(name,'utf8'), files=original.trimEnd().split('\n').map(line=>line.slice(66))
 assert(files.length>0&&!files.includes(name))
 for(const line of original.trimEnd().split('\n')){
  const path=line.slice(66)
  validate(path)
  const actual=hash(path), expected=line.slice(0,64)
  assert.equal(actual!==expected&&name===base?source120(path):actual,expected,'checksum mismatch '+path)
 }
 assert.deepEqual(files,[...new Set(files)].sort())
 if(name===extra)assert.deepEqual(files,evidence())
 else for(const required of [extra,dir+'/summary.json',dir+'/index.html','compat/payment.mjs','compat/probe.go.txt',
   'runs/matrix-102/inputs.json','runs/swap-102/scope.json','output/pdf/后端模型评测-v1.2.0.pdf'])assert(files.includes(required))
 console.log('Verified',files.length,'members of',name,hash(name))
}
if(mode==='seal'){
 assert(!existsSync(base),'the published v1.2.0 manifest is immutable')
 const d=read(dir+'/summary.json')
 assert(!d.preview&&d.version==='1.2.0'&&d.models.length===19)
 assert.equal(d.scope.executions,d.scope.databases)
 // Stage only the intended project files before sealing. No discovery outside Git and evidence().
 const git=(...args)=>execFileSync('git',args,{encoding:'utf8',maxBuffer:4*1024*1024})
 git('diff','--quiet')
 const files=git('ls-files','-z').split('\0').filter(f=>f&&f!==base&&f!==extra)
 const raw=evidence()
 const clone=new Set(files)
 for(const f of raw)assert(!clone.has(f),'raw file staged '+f)
 for(const f of files)assert(/^(?:\.gitignore|README\.md|(?:models(?:\.test)?\.mjs|go\.mod|(?:defense|receipts)(?:_test)?\.go)|(?:compat|stage1|reports|runs)\/.+|output\/(?:pdf\/[^/]+\.pdf|后端模型多档实测-完整包\.zip))$/.test(f),f)
 writeFileSync(extra,encode(raw))
 writeFileSync(base,encode([...files,extra]))
 check(base);check(extra)
}else if(mode==='check')check(base)
else if(mode==='evidence')check(extra)
else throw Error('Use seal, check or evidence')
