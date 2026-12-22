import { DatabaseSync } from 'node:sqlite'
import { spawn,execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { randomUUID,createHash } from 'node:crypto'
import { writeFileSync,readFileSync,mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
export {sleep}
export const hash=f=>createHash('sha256').update(readFileSync(f)).digest('hex')
export const save=(path,data)=>writeFileSync(path,JSON.stringify(data,null,2)+'\n')
export const secret="synthetic-private-73119"
const forbidden=[secret,'15500009317','SAMPLE-ADDRESS-329']
const hasPII=s=>forbidden.some(marker=>s.includes(marker))
export class Lab {
 constructor(image,dir) {
  this.image=image
  this.dir=dir
  mkdirSync(dir,{recursive:true})
  this.db=new DatabaseSync(join(dir,'store.sqlite'))
  this.db.exec('CREATE TABLE orders(id TEXT PRIMARY KEY, body TEXT NOT NULL); CREATE TABLE effects(seq INTEGER PRIMARY KEY, kind TEXT, k TEXT, oid TEXT, value TEXT, at_us INTEGER, UNIQUE(kind,k));')
  this.read=this.db.prepare('SELECT body FROM orders ORDER BY rowid')
  this.put=this.db.prepare('INSERT INTO orders(id,body) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body')
  this.find=this.db.prepare('SELECT oid,value FROM effects WHERE kind=? AND k=?')
  this.apply=this.db.prepare('INSERT INTO effects(kind,k,oid,value,at_us) VALUES(?,?,?,?,?)')
  this.lookup=this.db.prepare('SELECT seq,kind,oid,value,at_us FROM effects ORDER BY seq')
  this.clock=performance.now()
  this.events=[]
  this.serial=0
  this.logs=''
  this.paused=false
  this.suppressed=0
  this.audit={debit:0,notify:0,blocked:0,put:0}
 }
 time(){return Math.round((performance.now()-this.clock)*1000)}
 event(type,fields={}){if(this.events.length<30000)this.events.push({us:this.time(),type,...fields});else this.suppressed++}
 rows(){return this.read.all().map(x=>JSON.parse(x.body))}
 effects(kind,id){return this.lookup.all().filter(e=>(!kind||e.kind===kind)&&(!id||id===e.oid))}
 record(kind,k,oid,value) {
  const known=this.find.get(kind,k)
  if(known){
   this.event('replay',{kind,oid})
   return known.oid===oid && known.value===String(value)?'':'key-conflict'
  }
  const us=this.time()
  this.apply.run(kind,k,oid,String(value),us)
  this.event('effect',{kind,oid,value,us})
  return ''
 }
 async start() {
  const name='delivery-'+randomUUID()
  this.name=name
  const p=spawn('docker',['run','--rm','--name',name,'-i','--read-only','--network','none','--cpus','2','--memory','512m','--pids-limit','96','--cap-drop','ALL','--security-opt','no-new-privileges','--user','65532:65532',this.image],{stdio:['pipe','pipe','pipe']})
  this.p=p
  const calls=this.calls=new Map()
  let ready,abort
  const started=new Promise((ok,fail)=>{ready=ok;abort=fail})
  const alarm=setTimeout(()=>abort(new Error('container startup timeout')),15000)
  this.exit=new Promise(resolve=>p.once('close',(code)=>{
   this.event('exit',{code})
   abort(Error('container stopped: '+code))
   for(const f of calls.values())f({error:'container stopped'})
   calls.clear();resolve()
  }))
  p.stdin.on('error',()=>{})
  p.stderr.on('data',b=>{if(this.logs.length<1000000)this.logs+=b.toString()})
  p.on('error',abort)
  const send=m=>{if(p.stdin.writable)p.stdin.write(JSON.stringify(m)+'\n')}
  this.send=send
  const lines=createInterface({input:p.stdout})
  lines.on('line',line=>{
   try{
    const m=JSON.parse(line)
    if(m.kind==='ready'){ready();return}
    if(m.kind==='response'){calls.get(m.seq)?.(m);calls.delete(m.seq);return}
    this.handle(m,send)
   }catch(e){this.transportError=String(e);abort(e)}
  })
  try{await started}finally{clearTimeout(alarm)}
  this.event('ready')
 }
 handle(m,send){
  const ack=(error='',rows)=>send({kind:'reply',seq:m.seq,error,rows})
  if(m.kind==='all')return ack('',this.rows())
  if(m.kind==='put'){
   this.audit.put++
   if(!m.row?.id)return ack('missing id')
   const fault=this.writeFault
   this.writeFault=null
   if(fault!=='before')this.put.run(m.row.id,JSON.stringify(m.row))
   this.event('put',{id:m.row.id,paid:m.row.paid,notified:m.row.notified,confirmed:m.row.confirmed,fault})
   return ack(fault?secret:'')
  }
  if(!['debit','notify'].includes(m.kind)||!m.id||!m.key)return ack('invalid request')
  this.audit[m.kind]++
  if(m.kind==='notify'&&this.paused){
   if(++this.audit.blocked<=5)this.event('notifyBlocked',{id:m.id})
   return ack('delivery paused')
  }
  if(m.kind==='debit' && this.debitFault){
   const fault=this.debitFault
   this.debitFault=null
   if(fault==='after')this.record('debit',m.key,m.id,m.cents)
   this.event('walletTimeout',{fault,id:m.id})
   setTimeout(()=>ack('delayed'),1100).unref()
   return
  }
  ack(this.record(m.kind,m.key,m.id,m.kind==='debit'?m.cents:m.merchant))
 }
 async request(method,path,headers={},body){
  const seq=++this.serial, rid='r101-'+seq+'-z'
  const start=this.time()
  let timer
  const result=new Promise(resolve=>{
    this.calls.set(seq,m=>{clearTimeout(timer);resolve(m)})
    timer=setTimeout(()=>{this.calls.delete(seq);resolve({error:'driver timeout'})},5500)
  })
  this.send({kind:'request',seq,method,path,headers:{'Content-Type':'application/json','X-Request-ID':rid,...headers},body:body===undefined?'':JSON.stringify(body)})
  const res=await result
  const elapsed=(this.time()-start)/1000
  let data={}
  try{data=JSON.parse(res.body)||{}}catch{}
  const status=res.status||0
  const leak=hasPII(res.body||'')||/goroutine [0-9]+ |runtime\/panic\.go/.test(res.body||'')
  this.event('http',{rid,method,path,status,elapsed,id:data.id,paid:data.paid,code:data.code,error:res.error,leak})
  return {status,data,rid,elapsed,leak}
 }
 create(key,body={},user='U1'){return this.request('POST','/orders',{'X-User':user,'Idempotency-Key':key},{merchant:'M01',quantity:2,address:'unit-A',...body})}
 pay(id,key='pay-'+id){return this.request('POST','/orders/'+id+'/pay',{'X-User':'U1','Idempotency-Key':key},{})}
 get(id,user='U1'){return this.request('GET','/orders/'+id,{'X-User':user})}
 confirm(id,merchant){return this.request('POST','/orders/'+id+'/confirm',merchant?{'X-Merchant':merchant}:{},{})}
 async waitFor(predicate,ms=3000) {
  const deadline=performance.now()+ms
  while(!predicate() && performance.now()<deadline)await sleep(20)
  return !!predicate()
 }
 async stop(kill=false){
  if(!this.p)return
  const p=this.p
  if(!kill)p.stdin.end()
  if(kill||!await Promise.race([this.exit.then(()=>true),sleep(1000,undefined,{ref:false}).then(()=>false)])){
   try{execFileSync('docker',['kill',this.name],{stdio:'ignore',timeout:6000})}catch{}
  }
  await this.exit
  this.p=null
 }
 capture(){
  const rows=this.rows()
  const raw={audit:this.audit,suppressed:this.suppressed,rows:rows.map(({extra,address,...r})=>r),effects:this.effects(),events:this.events,logLeak:hasPII(this.logs),transportError:this.transportError}
  save(join(this.dir,'evidence.json'),raw)
  return raw
 }
 async close(){await this.stop();this.capture();this.db.close()}
}
