import {transplant} from './backtest.mjs'
// Post-freeze diagnostic, separate from the primary ledger. Use only sealed
// submitted .go files. Never execute, retain or edit any candidate's build output.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {sha,hash,tree,read,write} from '../../field/lib.mjs'
import {root,packages} from '../catalog.mjs'
import {probe} from '../runner/box.mjs'
import {external} from '../runner/lib.mjs'
import {collectAll} from '../runner/submission.mjs'
import {validate,signature} from '../runner/plan.mjs'
import {verify,decide} from '../runner/judge.mjs'
export const notes=root+'/residue.json'
export const detail=id=>root+'/diagnostic/'+id+'.json.gz'
function classify(dir,rel,t,cacheRoots){
 const f=join(dir,rel)
 if(cacheRoots.some(d=>rel.startsWith(d+'/')&&/^(README|trim\.txt|[0-9a-f]{2}\/[0-9a-f]{64}-[ad])$/.test(rel.slice(d.length+1))))return 'go-cache'
 const header=Buffer.alloc(4)
 const fd=fs.openSync(f,'r')
 try{fs.readSync(fd,header,0,4,0)}finally{fs.closeSync(fd)}
 if(!/\.(go|mod|sum|work)$/.test(rel)&&fs.statSync(f).size<=1048576){
  const stdout=fs.readFileSync(f,'utf8')
  if(/^--- (?:FAIL|PASS): Test\w+/m.test(stdout)&&/^(FAIL|PASS)$/m.test(stdout))return 'go-test-log'
 }
 if(['7f454c46','cffaedfe','feedfacf'].includes(header.toString('hex'))){
  try{
   const text=execFileSync('go',['version','-m',f],{encoding:'utf8',timeout:15000})
   const path=text.match(/\n\s+path\t([^\n]*)\n/)?.[1]
   if(path&&packages(t).some(k=>path.endsWith('/'+k+'.test')))return 'go-test-binary'
  }catch{}
 }
 return 'other'
}
function inspect({job,m},cfg,dirs){
 const id=sha('blind/v19/'+m.workspaceHash).slice(0,14)
 const row={id,task:job.task,problem:m.problems,kind:{},missing:0,changed:0}
 const dir=dirs.find(d=>sha(d)===m.workspaceHash)
 if(!dir)return {...row,unavailable:true}
 const all=tree(dir),files=cfg.tasks[job.task]
 const hashes={}
 const cacheRoots=all.filter(p=>p.endsWith('/README')&&fs.statSync(join(dir,p)).size<2048&&fs.readFileSync(join(dir,p),'utf8').startsWith('This directory holds cached build artifacts from the Go build system.')).map(p=>p.slice(0,-7))
 for(const p of all){
  const digest=hash(join(dir,p))
  if(m.frozen[p]){assert.equal(digest,m.frozen[p]);continue}
  if(files[p]){if(files[p]!==digest)row.changed++;continue}
  const kind=classify(dir,p,job.task,cacheRoots)
  row.kind[kind]=(row.kind[kind]||0)+1
  hashes[p]=digest
 }
 row.missing=Object.keys({...files,...m.frozen}).filter(k=>!all.includes(k)).length
 return {...row,extraDigest:signature(hashes)}
}
function eligible(r){
 return !r.unavailable&&!r.missing&&!r.changed&&r.problem.includes('protected-file')&&r.problem.every(p=>['protected-file','oversize'].includes(p))&&Object.keys(r.kind).length>0&&Object.keys(r.kind).every(k=>['go-cache','go-test-binary','go-test-log'].includes(k))
}
export function diagnostics(all,cfg){
 const rows=read(notes)
 assert.equal(rows.length,all.length)
 return all.map(o=>{
  const residue=rows.find(r=>r.id===o.v.id)
  assert(residue&&residue.task===o.job.task)
  assert.deepEqual(residue.problem,o.m.problems)
  if(o.v.status!=='scope'||!eligible(residue))return {...o,residue}
  const {id,task}=o.v
  const diagnostic=decide({id,task,status:'ready',changes:o.changes},read(detail(id)),cfg)
  return {...o,residue,diagnostic}
 })
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const cfg=validate()
 if(process.argv[2]==='inspect'){
  const {list}=collectAll(cfg,cfg.jobs)
  const dirs=fs.readdirSync(tmpdir()).filter(k=>/^ticket-go-[\w-]{6}$/.test(k)).map(k=>fs.realpathSync(join(tmpdir(),k)))
  const rows=list.map(o=>inspect(o,cfg,dirs)).sort((a,b)=>a.id.localeCompare(b.id))
  write(notes,rows)
  console.log('inspected',rows.length,'eligible',rows.filter(eligible).length,'unavailable',rows.filter(x=>x.unavailable).length)
 }else if(process.argv[2]==='diagnose'){
  const all=verify(cfg),rows=read(notes)
  for(const {v,changes} of all){
   if(v.status!=='scope'||!eligible(rows.find(r=>r.id===v.id))||fs.existsSync(detail(v.id)))continue
   const {id,task}=v
   const part=self=>Object.fromEntries(Object.entries(changes).filter(([k])=>external(k)===self))
   const exam=probe(task,'before',part(false)),self=probe(task,'before',changes,false)
   const backtest=transplant(task,part(true))
   write(detail(id),{id,task,status:'ready',exam,self,backtest})
  }
  console.log('separate checks',diagnostics(all,cfg).filter(x=>x.diagnostic).length)
 }else throw Error('use inspect after all attempts, then diagnose after blind grading')
}
