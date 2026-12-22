// Explain the absence of required tests separately; never reclassify a submission.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {join}from'node:path'
import {read,write,stamp,main,hash,sha,digest,sorted}from '../runner/lib.mjs'
import {validate}from './context.mjs'
import {taskInput}from '../runner/plan.mjs'
import {submission,testNames}from '../runner/judge.mjs'
import {probe}from '../runner/box.mjs'
export function assess(x,spec,source){
 const files={...spec.starter}
 for(const [k,b]of Object.entries(source))files[k]=sha(b)
 for(const [p,v]of Object.entries(spec.packages))files[p+'/v19_private_test.go']=sha(v.hidden)
 assert.equal(digest(sorted(files)),x.tree)
 if(x.image.error)return '编译未通过'
 assert.equal(x.results.length,4*Object.keys(spec.packages).length)
 const ok=x.results.every(q=>q.code===0&&!q.timeout&&!q.oom&&/^PASS$/m.test(q.stdout)&&
  [...spec.packages[q.folder].history,...spec.packages[q.folder].required].every(n=>testNames(q,'PASS').includes(n)))
 return ok?'独立业务与历史回归通过':'独立验收未通过'
}
export function scan(path,verify=false){
 const ctx=validate(path)
 for(const job of ctx.plan.jobs){
  const dir=join(path,'submissions',job.id),at=join(dir,'attempt.json')
  if(!fs.existsSync(at))continue
  const m=read(at)
  if(!m.sealedAt)continue
  const f=join(path,'progress',m.anonymous+'.json')
  if(!fs.existsSync(f))continue
  const v=read(f)
  if(v.status!=='scope'||v.issues.length!==1||v.issues[0]!=='no-new-test')continue
  const out=join(path,'supplement',v.id+'.json.gz'),result=join(path,'supplement',v.id+'.json')
  if(!verify&&fs.existsSync(result))continue
  const spec=taskInput(ctx,job.task)
  const {changes}=submission(join(dir,'patch'),spec)
  if(!verify&&!fs.existsSync(out))write(out,probe(spec,changes,'exam'))
  const data={note:assess(read(out),spec,changes),digest:hash(out)}
  if(verify)assert.deepEqual(read(result),data)
  else write(result,data,true)
  console.log(stamp(),v.id,data.note)
 }
}
if(main(import.meta)){
 const [base,mode]=process.argv.slice(2)
 function check(){
  const paths=['gpt','gemini'].map(d=>join(base,d))
  for(const path of paths)scan(path,mode==='verify')
  if(mode==='watch'&&paths.some(p=>!fs.existsSync(join(p,'anonymous.json'))))setTimeout(check,25000)
 }
 check()
}
