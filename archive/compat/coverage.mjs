// Check the union, not just uniqueness inside each batch.
// Persisted filesystem identities refer to the run machine. Also check that the current copy has no aliasing.
import assert from 'node:assert/strict'
import {lstatSync} from 'node:fs'
import {join} from 'node:path'
import {hash,read} from './catalog.mjs'

const once=(set,key,name)=>{
 assert(key&&!set.has(key),'Missing or reused '+name+' '+key)
 set.add(key)
}
export function inspectWorkspace(report){
 const execIds=new Set(),recordedFiles=new Set(),currentFiles=new Set(),containers=new Set(),workers=new Set(),names=new Set()
 const sections=[]
 function section(key,title){
  const row={key,title,executions:0,containers:0,requests:0,effects:0}
  sections.push(row)
  return (path,exec)=>{
   const root=join('runs',path)
   const r=read(join(root,'result.json'))
   assert.equal(r.case_exec_id,exec)
   assert(r.cleanStart&&r.containers.length&&!r.infrastructure)
   once(execIds,exec,'case execution')
   once(recordedFiles,r.db_identity,'recorded SQLite file')
   const db=join(root,'store.sqlite')
   const stat=lstatSync(db,{bigint:true})
   assert(stat.isFile()&&stat.nlink===1n,'Unexpected SQLite link')
   once(currentFiles,stat.dev+'/'+stat.ino,'current SQLite file')
   assert(Number.isInteger(r.pid)&&Number.isFinite(Date.parse(r.startedAt)))
   once(workers,r.pid+'@'+r.startedAt,'worker instance')
   const evidence=join(root,'evidence.json')
   assert.equal(hash(evidence),r.files['evidence.json'])
   const e=read(evidence)
   assert(!e.suppressed&&!e.transportError)
   const collect=t=>e.events.filter(x=>x.type===t)
   const gens=r.containers.map((_,i)=>i+1)
   for(const type of ['boot','policyVerified','revoke','removed'])assert.deepEqual(collect(type).map(x=>x.generation),gens)
   assert(collect('boot').every(x=>x.case_exec_id===exec))
   assert.deepEqual(collect('policyVerified').map(x=>x.id),r.containers.map(c=>c.id))
   for(const [i,c] of r.containers.entries()){
    assert.equal(c.generation,i+1)
    assert.match(c.id,/^[0-9a-f]{64}$/)
    assert(c.verified&&c.removed&&c.network==='none'&&c.readonly&&c.autoRemove&&c.mounts===0)
    assert(c.user==='65532:65532'&&c.cpu===2&&c.bytes===536870912&&c.pids===96&&c.capDrop.includes('ALL'))
    assert(c.security.some(s=>s==='no-new-privileges'||s==='no-new-privileges=true'))
    once(containers,c.id,'container')
    once(names,c.name,'container name')
   }
   row.executions++
   row.containers+=r.containers.length
   row.requests+=collect('http').length
   row.effects+=e.effects.length
  }
 }
 const standard=section('main','新版业务及隔离')
 for(const m of report.models)for(const [id,c] of Object.entries(m.cases||{}))standard(join(m.batch,m.round,m.id,id),c.exec)
 const old=section('legacy','旧题冻结提交补测')
 const prev=read('runs/s1-101/compat-final/index.json')
 for(const x of prev.records)old(join('s1-101/compat-final',x.model,x.id),x.case_exec_id)
 const shape=section('shapes','额外空值与类型')
 for(const m of report.shapes?.rows||[])for(const c of m.cases)shape(join(report.shapes.batch,m.id,c.id),c.exec)
 const retry=section('retry','延后重试')
 for(const m of report.retries?.records||[])for(const c of m.examples)retry(join(report.retries.batch,m.id,c.id),c.exec)
 const handoff=section('switch','直接切换及对照')
 for(const s of report.transitions?.scenarios||[])handoff(join(report.transitions.batch,s.model,s.id),s.case_exec_id)
 const conversion=section('history','事件格式往返转换')
 for(const s of report.history?.entries||[])conversion(join(report.history.batch,s.id),s.exec)
 const swap=section('swap','同题不同档位的实现切换')
 for(const s of report.swaps?.records||[])swap(join(report.swaps.batch,s.id),s.exec)
 const keep=section('retained','同题替换时复用首次键')
 for(const s of report.retained?.records||[])keep(join(report.retained.batch,s.id),s.exec)
 assert.equal(execIds.size,currentFiles.size)
 assert.equal(execIds.size,recordedFiles.size)
 assert.equal(execIds.size,workers.size)
 assert.equal(containers.size,names.size)
 assert.equal(report.tally.environments,sections[0].executions)
 assert.equal(report.tally.containers,sections[0].containers)
 assert.equal(report.tally.http,sections[0].requests)
 assert.equal(report.tally.effects,sections[0].effects)
 return {sections,executions:execIds.size,databases:recordedFiles.size,workers:workers.size,containers:containers.size}
}
