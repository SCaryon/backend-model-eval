import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {statSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {Lab,save,sleep} from '../stage1/lab.mjs'
import {policyOK} from './judge.mjs'
import {hash} from './catalog.mjs'

const docker = (...args) => execFileSync('docker',args,{timeout:12000,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
export class CaseLab extends Lab {
 constructor(image,dir,result) {
  super(image,dir)
  this.run=result
  this.generation=0
  this.stale={requests:0,replies:0}
  this.active=false
  this.run.containers=[]
  this.run.cleanStart=!this.rows().length && !this.effects().length && !this.paused &&
   !this.writeFault && !this.debitFault && !this.logs && Object.values(this.audit).every(v=>v===0)
  assert(this.run.cleanStart,'case must begin with empty state')
  const info=statSync(join(dir,'store.sqlite'),{bigint:true})
  this.run.db_identity=String(info.dev)+'/'+String(info.ino)
 }
 async start() {
  assert(!this.active && !this.p,'previous generation still attached')
  this.generation++
  this.active=true
  this.event('boot',{generation:this.generation,case_exec_id:this.run.case_exec_id})
  const entry={generation:this.generation,verified:false,removed:false}
  this.run.containers.push(entry)
  try {
   const starting=super.start()
   entry.name=this.name
   process.send?.({type:'container',name:this.name})
   await starting
   const [c]=JSON.parse(docker('inspect','--type=container',this.name))
   const h=c.HostConfig
   Object.assign(entry,{id:c.Id,image:c.Image,user:c.Config.User,network:h.NetworkMode,mounts:c.Mounts.length,
    readonly:h.ReadonlyRootfs,autoRemove:h.AutoRemove,capDrop:h.CapDrop,security:h.SecurityOpt,
    cpu:h.NanoCpus/1e9,bytes:h.Memory,pids:h.PidsLimit,verified:policyOK(c,this.image)})
   assert(entry.verified,'container isolation policy mismatch')
   this.event('policyVerified',{id:c.Id,generation:this.generation})
  } catch (e) {
   this.run.infrastructure=String(e.message).slice(0,300)
   throw e
  }
 }
 handle(m,send) {
  // Capturing the channel matters because the new Go process starts its platform sequence at 1 again.
  if (!this.active || send!==this.send) {
   this.stale.requests++
   this.event('staleRequestDropped',{generation:this.generation,kind:m.kind,seq:m.seq})
   return
  }
  const generation=this.generation
  const guarded=reply=>{
   if (!this.active || generation!==this.generation || send!==this.send) {
    this.stale.replies++
    this.event('staleReplyDropped',{from:generation,to:this.generation,seq:reply.seq})
    return
   }
   send(reply)
  }
  // The isolation canary holds a real, already-committed wallet reply until a replacement process is ready.
  if(m.kind==='debit' && this.holdWallet) {
   this.holdWallet=false
   return super.handle(m,sendLater=>{
    this.event('holdReply',{generation,seq:sendLater.seq})
    this.deliverHeld=()=>{this.deliverHeld=null;guarded(sendLater)}
   })
  }
  return super.handle(m,guarded)
 }
 async stop(kill=false) {
  if(!this.p)return
  this.active=false // Revoke the channel before killing the service, including pending asynchronous acks.
  const c=this.run.containers.at(-1)
  this.event('revoke',{generation:this.generation})
  await super.stop(kill)
  for(let attempts=0;attempts<6;attempts++) {
   const filter=c.id?'id='+c.id:'name=^/'+c.name+'$'
   if(!docker('ps','--all','--no-trunc','--quiet','--filter',filter)){c.removed=true;break}
   await sleep(150)
  }
  assert(c.removed,'container still present after exit')
  this.event('removed',{generation:this.generation})
 }
}
export async function execute(job,fn) {
 const {dir,image,model,id,case_exec_id}=job
 const result={case_exec_id,model,id,image,seed:101,pid:process.pid,startedAt:new Date().toISOString(),
  runtime:job.runtime,checks:[],metrics:{},status:'review'}
 const d=new CaseLab(image,dir,result)
 const check=(label,ok,actual)=>result.checks.push({label,pass:!!ok,actual})
 const t=performance.now()
 try {
  if(job.seedRow) {
   d.put.run(job.seedRow.id,JSON.stringify(job.seedRow))
   d.event('historicalOrder',{id:job.seedRow.id,legacy:true})
   for(const record of job.seedEffects??[])assert.equal(d.record(...record),'')
  }
  job.beforeStart?.(d)
  await d.start()
  await fn(d,check,result.metrics,model)
  assert(result.checks.length,'no completed assertions')
  assert(!d.transportError,'transport failed')
  assert(!d.suppressed,'evidence capped')
  result.status=result.checks.every(x=>x.pass)?'pass':'fail'
 } catch(e) {
  result.problem=String(e.stack||e).slice(0,500)
 } finally {
  try{await d.close()}catch(e){result.status='review';result.infrastructure=String(e.message).slice(0,300)}
  if(!result.containers.every(c=>c.removed && c.verified)||!result.cleanStart||result.infrastructure||d.transportError||d.suppressed)result.status='review'
  result.elapsedMS=Math.round(performance.now()-t)
  result.stale=d.stale
  result.files={}
  for(const f of ['evidence.json','store.sqlite','orders.json','deadline.json']) {
   const file=join(dir,f)
   if(existsSync(file))result.files[f]=hash(file)
  }
  if(!result.files['store.sqlite']||!result.files['evidence.json']||(id==='R03' && !result.files['deadline.json']))result.status='review'
  save(join(dir,'result.json'),result)
  console.log(model,id,result.status,result.checks.filter(x=>!x.pass).map(c=>c.label).join(' · '),(result.infrastructure||result.problem||'').split('\n')[0])
 }
 return result
}
