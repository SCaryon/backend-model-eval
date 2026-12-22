// Second reader. No import of the Go test classifier or the business verdict parser.
import assert from 'node:assert/strict'
import {at,series,txt,root} from './common.mjs'
import {followPlan} from './recheck/plan.mjs'
import {childTests,child as childID} from './relay/plan.mjs'
import {tape,id,topic,named} from './snapshots.mjs'
import {names} from './business/catalog.mjs'
import {fixture} from './business/reference.mjs'

const match=(s,re)=>[...s.matchAll(re)].map(m=>m[1])
function rawTest(out,key){
 const lines=out.stdout.split(/\r?\n/)
 const tokens=lines.filter(row=>row.startsWith('OBSERVED_VARIANT '))
 const data=tokens.length===1?tokens[0].trim().split(' '):[]
 const good=data.length===3&&data[1]===key&&/^\d+$/.test(data[2])
 const hit=good?Number(data[2]):null
 const failed=match(out.stdout,/^\s*--- FAIL: (\S+) \(/gm),passed=match(out.stdout,/^--- PASS: (Test\S+) \(/gm)
 const crash=out.error||out.oom||!good||/^(?:panic:|fatal error:|signal: killed|runtime: out of memory)/m.test(out.stdout+'\n'+out.stderr)
 return {lines,hit,pass:!crash&&out.exit===0&&failed.length===0&&passed.length>0,failed,passed,
  failure:!crash&&failed.length>0&&out.exit===1}
}
function verifyLine(r,key,trio,controls,summary){
 const [file,n]=summary.line.split(':')
 const code=r.job||r.original?txt(root+'/submissions/'+(r.original??id(r))+'/files/'+file+'.txt'):
   (r.id===childID?childTests():fixture(r.task))[file]
 assert(code?.split('\n')[Number(n)-1]?.trim(),id(r)+' '+key)
 for(const a of trio){
  assert(a.failed.includes(summary.test))
  assert(a.lines.some(s=>s.trimStart().startsWith(summary.line+':')))
 }
 for(const c of controls)assert(!c.lines.some(s=>s.trimStart().startsWith(summary.line+':')&&c.failed.includes(summary.test)))
}
function probe(r,counts){
 const q=r.score.quality
 if(!q)return
 const row=id(r),task=topic(r)
 if(!q.runs){
  assert(!q.valid&&q.rows.every(x=>x.state==='unavailable'))
  counts.unavailable+=q.rows.length
  return
 }
 const trial=key=>series.map(n=>rawTest(at(row,'probe-'+key+'-'+n),key))
 const control=trial('control')
 const valid=control.every(x=>x.pass&&!x.hit)&&control[0].passed.some(name=>control.every(x=>x.passed.includes(name)))
 assert.equal(q.valid,valid,row)
 let caught=0
 for(const key of names(task)){
  const trio=trial(key),m=q.rows.find(x=>x.variant===key)
  assert.deepEqual(trio.map(x=>x.hit),m.hits)
  let label
  if(!valid)label='control'
  else if(trio.every(x=>x.pass&&x.hit===0))label='untouched'
  else if(trio.every(x=>x.pass&&x.hit>0))label='missed'
  else if(trio.every(x=>x.failure&&x.hit>0)&&m.line){
   verifyLine(r,key,trio,control,m);label='caught';caught++
  }else label='review'
  assert.equal(m.state,label,row+' '+key)
  counts[label]++
 }
 assert.equal(q.detected,valid?caught:null,row)
}
function checkExhibits(t,n,a){
 // The three short customer examples have hand-checked facts independent of the host state model.
 if(a.Error||!a.Data)return false
 if(t==='receipt')return a.Data.Live===2&&a.Data.Rev===1&&a.Data.Added===2
 if(t==='restore')return a.Data.Dock===true&&a.Data.Fresh===true&&a.Data.Desk===false
 const want=n===2?['plum']:['plum','fern']
 return a.Data.End===1&&a.Data.Base===0&&JSON.stringify(a.Data.Rows.map(x=>x.Card.Key))===JSON.stringify(want)
}
const classes=()=>({caught:0,untouched:0,missed:0,review:0,control:0,unavailable:0})
export function crosscheck(d){
 const used=new Set(),images=new Set(),checks=classes(),references=classes(),followup=classes(),corrected=classes()
 const recovery=classes(),relayChecks=classes()
 const tapes=new Map()
 const confirm=n=>{
  if(!tapes.has(n))tapes.set(n,followPlan(n))
  return tapes.get(n)
 }
 const total={containers:0,builds:0,ordinary:0,restarts:0,resumed:0,blocked:0,checkedAssertions:0,exactExamples:0}
 for(const r of d.all){
  const key=id(r),t=topic(r)
  const b=at(key,'build')
  total.builds++
  assert.equal(b.task,t)
  for(const p of Object.keys(r.records)){
   if(p==='build.json.gz')continue
   const out=at(key,p.slice(0,-8))
   if(r.channels&&p.startsWith('probe-')){
    const [_,k,rep]=p.match(/^probe-(\w+)-(\d)\.json\.gz$/)
    const chan=r.channels[k][Number(rep)-1]
    if(!chan.invalid){
     const tokens=out.stdout.split('\n').filter(x=>x.startsWith('PROCESS_COUNTS '))
     assert.deepEqual(tokens,['PROCESS_COUNTS '+[chan.children,chan.direct,chan.indirect].join(' ')])
     assert.equal(rawTest(out,k).hit,chan.direct+chan.indirect)
    }
   }
   const box=out.box
   assert(box.network==='none'&&out.removed&&box.readOnly&&box.user==='65532:65532')
   for(const identifier of [box.id,box.name]){assert(!used.has(identifier));used.add(identifier)}
   images.add(box.image)
   total.containers++
   const m=p.match(/^(?:main-([123])|race)\.json.gz$/)
   if(!m)continue
   const n=Number(m[1]||1)
   const round=m[1]?r.score.main[n-1]:r.score.race
   if(!m[1])assert.equal(out.stderr.includes('WARNING: DATA RACE'),round.race)
   if(!round.checks){assert(!round.pass);continue}
   assert.equal(out.exit,0)
   const ret=JSON.parse(out.stdout),task=key.startsWith('follow-')?confirm(n):tape(t,n)
   if(round.pass)assert.equal(ret.length,task.facts.length)
   let measured=0
   for(const [i,op] of task.input.Ops.entries()){
    const a=ret[i],fact=task.facts[i]
    if(!a||a.ID!==op.ID){assert(!round.pass);continue}
    measured+=fact.parallel?.length??1
    if(a.Error!==fact.error)assert(round.issues.some(x=>x.id===op.ID),key+' '+op.ID)
    if(!r.job||!m[1])continue
    if(a.Error==='blocked')total.blocked++
    if(op.Action==='restart'){
     total.restarts++
     if(!a.Error){
      assert.deepEqual(a.Data,{Fresh:true,Desk:!!op.Room,Dock:!!op.Full})
      total.resumed++
     }
    }
    if(op.ID===named[t]){
     if(checkExhibits(t,n,a))total.exactExamples++
     else assert(round.issues.some(x=>x.id===op.ID),key+' '+op.ID)
    }
   }
   assert.equal(measured,round.observations)
   if(m[1]&&r.job)total.ordinary+=measured
  }
  if(key.startsWith('relay-'))probe(r,r.original?recovery:relayChecks)
  else probe(r,r.job?checks:r.original?followup:key.startsWith('follow-')?corrected:references)
 }
 if(d.index){
  assert.equal(total.builds,d.index.totals.builds)
  assert.equal(total.containers,d.index.totals.containers)
 }
 total.checkedAssertions=checks.caught+references.caught+followup.caught+corrected.caught+recovery.caught+relayChecks.caught
 assert.equal(references.caught,24)
 if(d.supplement)assert.equal(corrected.caught,8)
 if(d.relay)assert.equal(relayChecks.caught,16)
 return {...total,checks,referenceChecks:references.caught,followup,correctedChecks:corrected.caught,
  recovery,relayChecks:relayChecks.caught,images:images.size}
}
