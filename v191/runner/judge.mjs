import fs from 'node:fs'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {read,write,digest,sha,hash,stamp,policy,sorted,targets,walk,version} from './lib.mjs'
import {testFile,allowed,forbidden,maxBytes} from './collect.mjs'
import {probe} from './box.mjs'

export const testNames=(r,tag)=>Array.from(r.stdout.matchAll(new RegExp('^--- '+tag+': (Test[^\\s/]+) ','gm')),m=>m[1])
export function submission(dir,spec){
 const m=read(join(dir,'receipt.json'))
 assert.equal(m.starter,digest(spec.starter))
 const extra=read(join(dir,'artifacts.json.gz'))
 assert.equal(digest(extra),m.artifacts.digest)
 const kinds={}
 let bytes=0
 for(const e of extra){
  assert(['go-cache','go-test-binary','go-test-log'].includes(e.kind))
  assert.match(e.pathHash,/^[0-9a-f]{64}$/)
  assert.match(e.hash,/^[0-9a-f]{64}$/)
  assert(Number.isSafeInteger(e.size)&&e.size>=0)
  kinds[e.kind]=(kinds[e.kind]||0)+1
  bytes+=e.size
 }
 assert.deepEqual(kinds,m.artifacts.counts)
 assert.equal(bytes,m.artifacts.bytes)
 assert.equal(m.clean,!extra.length&&!m.blocked.length)
 assert(m.blocked.every(x=>m.problems.includes(x.reason)))
 const changes={}
 for(const [p,h] of Object.entries(m.frozen)){
  assert(allowed(spec,p)&&(!testFile(p)||!Object.hasOwn(spec.starter,p)))
  const data=fs.readFileSync(join(dir,'files',p+'.txt'))
  assert.equal(h,sha(data))
  assert(h!==spec.starter[p]&&data.length<=maxBytes)
  if(forbidden(data.toString()))assert(m.problems.includes('unsupported-build'))
  changes[p]=data
 }
 assert.deepEqual(walk(dir).map(x=>x.regular&&x.p),['artifacts.json.gz','receipt.json',...Object.keys(changes).map(p=>'files/'+p+'.txt')].sort())
 if(!m.problems.length){
  const keys=Object.keys(changes)
  assert(keys.length<=24&&keys.some(testFile)&&keys.some(p=>!testFile(p)))
 }
 return {m,changes}
}
export function attempt(meta){
 if(!meta)return 'ready'
 if(meta.timedOut||meta.elapsedMS>policy.minutes*60000)return 'timeout'
 if(meta.reroutes?.length||meta.observed?.some(x=>x!==meta.requested))return 'rerouted'
 if(meta.completed&&!meta.failed&&meta.code===0)return 'ready'
 if(meta.failures?.some(x=>['auth','quota','transport','client'].includes(x)))return 'infrastructure'
 return 'incomplete'
}
const select=(changes,track)=>Object.fromEntries(Object.entries(changes).filter(([k])=>
 track==='self'||testFile(k)===(track==='backtest')))
export function specId(spec){
 const {dir,...contract}=spec
 return digest(contract)
}
export function evaluate(spec,sub,status='ready'){
 const record={version,contract:specId(spec),receipt:digest(sub.m),status,started:stamp()}
 if(status==='ready'&&!sub.m.problems.length){
  for(const key of ['exam','self','backtest'])record[key]=probe(spec,select(sub.changes,key),key,key!=='backtest')
 }
 record.finished=stamp()
 return record
}
function validateTrack(spec,sub,track,x){
 assert.equal(x.track,track)
 const files={...spec.starter}
 for(const [k,b] of Object.entries(select(sub.changes,track)))files[k]=sha(b)
 if(track==='exam')for(const p of targets(spec))files[p+'/v19_private_test.go']=sha(spec.packages[p].hidden)
 assert.equal(x.tree,digest(sorted(files)))
 if(x.image.error){
  assert.equal(x.results.length,0)
  return
 }
 assert.match(x.image.id,/^sha256:[a-f0-9]{64}$/)
 const rounds=track==='backtest'?[1]:[1,2,3,4]
 assert.deepEqual(x.results.map(r=>[r.folder,r.round,r.race]),targets(spec).flatMap(p=>rounds.map(n=>[p,n,n===4])))
}
export function decide(spec,sub,x){
 assert.equal(x.version,version)
 assert.equal(x.contract,specId(spec))
 assert.equal(x.receipt,digest(sub.m))
 assert(['ready','timeout','infrastructure','incomplete','rerouted'].includes(x.status))
 const r={status:x.status,clean:sub.m.clean,artifacts:sub.m.artifacts.counts,issues:[],delivered:false,regression:'untested',tests:[]}
 if(x.status!=='ready'){
  if(['infrastructure','rerouted'].includes(x.status))r.delivered=null
  r.issues=[x.status]
  return r
 }
 if(sub.m.problems.length)return {...r,status:'scope',issues:sub.m.problems}
 const tags=new Set()
 const normal=row=>row.code===0&&!row.timeout&&!row.oom&&/^PASS$/m.test(row.stdout)&&!testNames(row,'FAIL').length&&!/DATA RACE/.test(row.stderr+row.stdout)
 for(const track of ['exam','self','backtest']){
  const v=x[track]
  validateTrack(spec,sub,track,v)
  if(track==='backtest'){
   r.regression=v.image.error?'incompatible':v.results.every(normal)?'not-reproduced':
    v.results.some(q=>testNames(q,'FAIL').some(n=>r.tests.includes(q.folder+'/'+n)))?'reproduced':'inconclusive'
   continue
  }
  if(v.image.error){tags.add(track+'-compile');continue}
  for(const p of targets(spec)){
   const {history,required}=spec.packages[p]
   const rows=v.results.filter(q=>q.folder===p)
   for(const q of rows){
    if(!normal(q))tags.add(track+'-failed')
    const passed=testNames(q,'PASS')
    if(!history.every(n=>passed.includes(n)))tags.add('history-incomplete')
    if(track==='exam'&&!required.every(n=>passed.includes(n)))tags.add('business-incomplete')
    if(q.oom||q.timeout)tags.add('resource')
    if(/DATA RACE/.test(q.stdout+q.stderr))tags.add('race')
    for(const n of testNames(q,'FAIL'))tags.add((required.includes(n)?'business':history.includes(n)?'history':'self')+'/'+n)
   }
   if(track==='self'){
    const stable=testNames(rows[0],'PASS').filter(n=>!history.includes(n)&&rows.every(q=>testNames(q,'PASS').includes(n)))
    if(!stable.length)tags.add('no-stable-test/'+p)
    r.tests.push(...stable.map(n=>p+'/'+n))
   }
  }
 }
 r.issues=[...tags]
 r.delivered=!r.issues.length
 r.status=r.delivered?'passed':'failed'
 return r
}
export function grade(spec,dir,out,status='ready',verify=false){
 const sub=submission(dir,spec)
 const x=verify?read(out):evaluate(spec,sub,status)
 assert.equal(x.status,status)
 const result=decide(spec,sub,x)
 if(!verify)write(out,x)
 return {...result,digest:hash(out)}
}
