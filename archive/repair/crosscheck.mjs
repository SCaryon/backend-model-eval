// Cross-check successful outcomes against the observed, fixed reference, not the candidate's own assertions.
// Dynamic before/after reads remain independently validated by the full snapshot oracle.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {read,home,hash,oldTests} from './lib.mjs'
import {evidenceDir,dataDir} from './plan.mjs'
import {folioPlan} from './judge/folio.mjs'
const open=(d,n)=>read(join(d,n+'.json.gz'))
const output=r=>{
 assert(!r.oom&&!r.error&&r.exit===0)
 return JSON.parse(r.stdout)
}
function card(r){
 if(r.Error)return r.Error
 const d=r.Data
 return {items:d.Items,count:d.Count,revision:d.Revision,
  next:d.Next?JSON.parse(Buffer.from(d.Next.slice(2),'base64url').toString()):null}
}
function inspectFolio(rows,ref,input){
 assert.equal(rows.length,ref.length)
 let stable=0,dynamic=0
 for(const [i,r] of rows.entries()){
  const e=ref[i]
  assert.equal(r.ID,e.ID)
  assert.equal(r.Applied,e.Applied)
  assert.equal(r.Problem,e.Problem)
  if(!e.Results)continue
  assert.equal(r.Results.length,e.Results.length)
  assert(r.Reads<=3*r.Results.length)
  if(input[i].Change){dynamic+=r.Results.length;continue}
  // Some clients encode the same cursor with a different JSON field order.
  assert.deepEqual(r.Results.map(card),e.Results.map(card))
  stable+=r.Results.length
 }
 return {stable,dynamic}
}
function inspectStream(rows,ref){
 const values=new Map(rows.map(x=>[x.Key,x.Value]))
 for(const {Key,Value} of ref){
  if(Key==='churn.residual')assert(values.get(Key)<=6)
  else assert.deepEqual(values.get(Key),Value,Key)
 }
 return ref.length
}
export function inspectRaw(result){
 const ids=new Set(),names=new Set()
 const count={folioReads:0,concurrentReads:0,streamFacts:0,publicTests:0,assertions:0,races:0,containers:0}
 const references={}
 for(const {job,m,score} of result.rows){
  if(!m.submitted)continue
  const dir=evidenceDir(job.id),task=job.task
  for(const name of Object.keys(result.evidenceHashes[job.id].evidence)){
   if(name==='build.json.gz')continue
   const r=read(join(dir,name))
   assert(!ids.has(r.box.id)&&!names.has(r.box.name)&&r.removed)
   ids.add(r.box.id);names.add(r.box.name)
   if(/^race\.json/.test(name)&&r.stderr.includes('WARNING: DATA RACE'))count.races++
  }
  if(score.self.pass){
   const r=open(dir,'test')
   assert.equal(r.exit,0)
   assert(r.stdout.split('\n').includes('PASS'))
   for(const expected of [...oldTests[task],...score.self.added]){
    assert(r.stdout.includes('--- PASS: '+expected+' ('))
    count.publicTests++
   }
  }
  for(const [i,trial] of score.main.entries()){
   if(!trial.pass)continue
   const name='main-'+(i+1),key=task+'/'+name
   const observed=output(open(dir,name))
   const ref=references[key]??=output(open(join(home,'controls',task+'-control'),name))
   if(task==='folio'){
    const {stable,dynamic}=inspectFolio(observed,ref,folioPlan(i+1).input)
    count.folioReads+=stable;count.concurrentReads+=dynamic
   }else count.streamFacts+=inspectStream(observed,ref)
  }
  for(const row of score.quality.rows.filter(v=>v.state==='caught')){
   const [file]=row.line.split(':')
   assert.equal(hash(join(dataDir(job.id),'files',file+'.txt')),m.frozen[file])
   for(const n of [1,2,3]){
    const fixed=open(dir,'control-'+n),bad=open(dir,row.variant+'-'+n)
    assert.equal(fixed.exit,0)
    assert.equal(bad.exit,1)
    assert(!fixed.stdout.includes(row.line+':'))
    assert(bad.stdout.includes(row.line+':'))
    assert(bad.stdout.includes('--- FAIL: '+row.test+' ('))
    assert(bad.stdout.includes('OBSERVED_VARIANT '+row.variant+' '+row.hits[n-1]+'\n'))
    assert(row.hits[n-1]>0)
    count.assertions++
   }
  }
  if(job.id==='neon-high-stream-2')for(const n of [1,2,3]){
   const run=open(dir,'cancel-'+n)
   assert.equal(run.exit,2)
   assert(run.stderr.includes('test timed out after 15s'))
   assert(run.stdout.includes('lifecycle_test.go:117: timed out waiting for active handler cancel'))
   assert(!run.stdout.includes('OBSERVED_VARIANT'))
  }
 }
 count.containers=ids.size
 assert.equal(count.containers,result.boxes)
 assert.equal(count.races,result.rows.filter(r=>r.score?.race?.race).length)
 return count
}
