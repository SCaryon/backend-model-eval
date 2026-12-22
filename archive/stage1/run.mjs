import fs from 'node:fs'
import {join,resolve} from 'node:path'
import {strict as assert} from 'node:assert'
import {Lab,save,hash} from './lab.mjs'
import {createHash} from 'node:crypto'
export const read=f=>JSON.parse(fs.readFileSync(f,'utf8'))
export const plan=read('stage1/plan.json')
const [batch,revision]=process.argv.slice(2)
assert.match(batch||'',/^[a-z0-9-]+$/)
assert.match(revision||'',/^[a-z0-9-]+$/)
export const root=resolve('runs',batch)
const inputs=read(join(root,'inputs.json'))
const common=createHash('sha256').update(JSON.stringify(inputs)).digest('hex')
assert.equal(hash('stage1/plan.json'),inputs.plan)
export const dest=join(root,revision)
const jobs=plan.models.map(model=>{
 const dir=join(root,model)
 const build=read(join(dir,'build.json')), submit=read(join(dir,'attempt.json'))
 assert.equal(build.configHash,common)
 assert.equal(submit.configHash,common)
 for(const [n,sha] of Object.entries(submit.frozen))assert.equal(hash(join(dir,n+'.txt')),sha)
 assert.match(build.image,/^sha256:[0-9a-f]{64}$/)
 return {model,image:build.image}
})
export async function pair(id,exercise) {
 await Promise.all(jobs.map(async job=>{
  const dir=join(dest,job.model,id)
  fs.mkdirSync(join(dest,job.model),{recursive:true})
  fs.mkdirSync(dir)
  const started=Date.now()
  const d=new Lab(job.image,dir)
  const result={...job,id,seed:plan.seed,startedAt:new Date(started).toISOString(),checks:[],metrics:{},runner:hash(process.argv[1]),driver:hash('stage1/lab.mjs'),orchestration:hash('stage1/run.mjs')}
  const check=(label,ok,actual)=>result.checks.push({label,pass:!!ok,actual})
  try{
   await d.start()
   await exercise(d,check,result.metrics,job.model)
   if(d.transportError)throw Error(d.transportError)
   if(!result.checks.length)throw Error('no observations')
   result.status=result.checks.every(c=>c.pass)?'pass':'fail'
  } catch(e){
   result.status='review'
   result.problem=String(e.stack).slice(0,500)
  } finally{
   await d.close()
   result.elapsedMS=Date.now()-started
   result.evidence=hash(join(dir,'evidence.json'))
   result.database=hash(join(dir,'store.sqlite'))
   save(join(dir,'result.json'),result)
   console.log(job.model,id,result.status,result.metrics,result.checks.filter(c=>!c.pass),result.problem||'')
  }
 }))
}
