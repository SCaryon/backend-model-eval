import assert from 'node:assert/strict'
import {Room,remove,batch,query} from '../../lab/business/oracle.mjs'
import {Script} from './tape.mjs'

// Only the host keeps complete snapshots going back to revision zero.
// It derives reversals by reading the target's original request and history.
const valid=s=>!!s&&Buffer.byteLength(s)<=96&&s===s.trim()&&!/[\x00\r\n]/.test(s)
class History extends Room{
 find(d,t){return this.orders.find(x=>x.Device===d&&x.Ticket===t)}
 post(b,kind='post'){
  if(![b.Room,b.Device,b.Ticket].every(valid)||!b.Edits.length||b.Edits.length>64)return 'input'
  const prior=this.find(b.Device,b.Ticket)
  if(prior&&prior.kind!==kind)return 'reused'
  const rc=super.post(b)
  if(!prior&&typeof rc==='object')this.orders.at(-1).kind=kind
  return rc
 }
 undo(u){
  const {Room,Device,Ticket,TargetDevice:d,TargetTicket:t}=u
  if(![Room,Device,Ticket,d,t].every(valid))return 'input'
  const prior=this.find(Device,Ticket)
  if(prior)return prior.undo?.TargetDevice===d&&prior.undo?.TargetTicket===t?prior.receipt:'reused'
  const target=this.find(d,t)
  if(target?.kind!=='reversible')return 'gap'
  const rev=target.receipt.Rev
  const keys=new Set(target.edits.map(e=>e.Card.Key))
  if(this.orders.slice(rev).some(x=>x.edits.some(e=>keys.has(e.Card.Key))))return 'stale'
  if(target.maximum)return 'stale'
  const edits=Array.from(keys,k=>{
   const original=this.snapshots[rev-1].get(k)
   const gen=this.snapshots[rev].get(k).Card.Gen+1
   return !original||original.Erase?remove(k,gen):{Erase:false,Card:{...original.Card,Gen:gen}}
  })
  const rc=this.post(batch(Room,Ticket,edits,Device),'undo')
  assert.equal(typeof rc,'object')
  this.orders.at(-1).undo=u
  return rc
 }
}

export class Story extends Script {
 room(k){
  if(!this.rooms.has(k)){
   const r=new History(k)
   this.workloads.push(r);this.rooms.set(k,r);assert(this.rooms.size<=6)
  }
  return this.rooms.get(k)
 }
 reversible(Batch,note='',maximum=false){
  const r=this.room(Batch.Room),rc=r.post(Batch,'reversible')
  // The Go driver supplies ^uint64(0) directly. Only the error and counts
  // are compared in this scene, never a rounded JS numeric representation.
  if(maximum){assert.equal(typeof rc,'object');r.orders.at(-1).maximum=true}
  this.add(maximum?'maximum':'reversible',{Batch},rc,note)
  return rc
 }
 undo(Undo,note=''){
  const rc=this.room(Undo.Room).undo(Undo)
  this.add('undo',{Undo},rc,note)
  return rc
 }
 joint(Undo,View,N){
  const r=this.room(View.Room),Query=query(View)
  const before=[null,r.preview(View),r.page(Query),r.preview(View)]
  const rc=r.undo(Undo)
  assert.equal(typeof rc,'object')
  const after=[rc,r.preview(View),r.page(Query),r.preview(View)]
  before[0]=rc
  this.add('joint',{N,Undo,View,Query},null,'同票并发撤销，穿插预览、读取和保存后打开',Array.from({length:N},(_,i)=>[before[i%4],after[i%4]]))
 }
}
