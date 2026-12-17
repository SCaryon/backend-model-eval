// Single-sample read-only inspection. "extract" only writes a new user-named copy.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join,resolve} from 'node:path'
import {hash,read,taskDir,variants} from './lib.mjs'
import {evidenceDir} from './plan.mjs'
import {submission} from './audit.mjs'
import {compact,light} from './results.mjs'
import {plan} from './judge/assess.mjs'
import {rowOf,sources} from './report/data.mjs'

const [id,mode='overview',name,which]=process.argv.slice(2)
if(!fs.existsSync(compact))throw Error('尚未封存结果')
const history=light()
const entry=history.rows.find(r=>r.job.id===id)
assert(entry,'use a session ID from attempts.csv')
const {job,m,score}=entry
const dump=x=>console.log(JSON.stringify(x,null,2))
const raw=k=>{
 const key=k+'.json.gz',file=join(evidenceDir(job.id),key)
 const expected=history.evidenceHashes[job.id].evidence[key]
 assert(expected,'this observation was not run')
 assert(fs.existsSync(file),'需要 v1.4.0 完整 ZIP 中的原始执行。')
 assert.equal(hash(file),expected)
 return read(file)
}
if(mode==='overview'){
 const a=rowOf(entry)
 dump({id,profile:a.label,task:job.task,phase:job.phase,submitted:m.submitted,seconds:a.elapsed,
  reason:a.reason,source:m.frozen,main:a.rounds,race:a.race,raceIssues:a.raceIssues,regression:a.variants,digest:entry.digest})
}else if(mode==='source'){
 const files=sources(id,job.task,m.changed,true)
 for(const file of files){
  if(name&&file.path!==name)continue
  console.log('---',file.path,'+',file.add,'-',file.del)
  for(const [i,j,text] of file.rows)console.log(j&&i?' ':j?'+':'-',String(j||i).padStart(4),text)
 }
 assert(!name||m.changed.includes(name))
}else if(mode==='test'){
 assert(score,'no test submitted')
 if(!name)dump(score.quality)
 else{
  assert(Object.hasOwn(variants[job.task],name)||name==='control')
  const item=name==='control'?score.quality.control:score.quality.rows.find(r=>r.variant===name)
  if(!which)dump(item)
  else{
   assert(/^[123]$/.test(which))
   const r=raw(name+'-'+which)
   dump({item,exit:r.exit,ms:r.ms,stdout:r.stdout,stderr:r.stderr})
  }
 }
}else if(mode==='trace'||mode==='race'){
 const race=mode==='race'
 const n=race?1:Number(name??1),point=race?name:which
 assert([1,2,3].includes(n))
 const r=raw(race?'race':'main-'+n)
 const out={exit:r.exit,ms:r.ms,box:r.box,stderr:r.stderr}
 const suite=plan(job.task,n,race)
 if(r.exit!==0)dump(out)
 else if(!point)dump({...out,observations:JSON.parse(r.stdout)})
 else if(job.task==='folio'){
  const i=suite.expected.findIndex(x=>x.id===point)
  assert(i>=0,'unknown request')
  dump({request:suite.input[i],expected:suite.expected[i],observed:JSON.parse(r.stdout)[i]})
 }else{
  assert(Object.hasOwn(suite.expected,point),'unknown check')
  dump({id:point,expected:suite.expected[point],observed:JSON.parse(r.stdout).find(r=>r.Key===point)?.Value??null})
 }
}else if(mode==='extract'){
 assert(name&&/^[A-Za-z0-9_-]{1,64}$/.test(name)&&m.submitted)
 const target=resolve('.local',name)
 assert(!fs.existsSync(target),'destination exists')
 fs.mkdirSync('.local',{recursive:true})
 const {changes}=submission(job,history.cfg)
 fs.cpSync(taskDir(job.task),target,{recursive:true,force:false,errorOnExist:true})
 for(const [p,bytes] of Object.entries(changes)){
  fs.writeFileSync(join(target,p),bytes)
  assert.equal(hash(join(target,p)),m.frozen[p])
 }
 console.log('Reconstructed without execution: .local/'+name)
}else throw Error('use overview, source, test, trace, race, extract')
