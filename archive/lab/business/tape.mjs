import assert from 'node:assert/strict'
import {query,Room,Receiver} from './oracle.mjs'

export const groups={batch:'批次与回执',history:'整理与重开',delta:'增量移除',page:'同批跨页',bridge:'旧端续传',terminal:'展板接收',journey:'完整交接',size:'长历史',shared:'并发一致性'}
export class Tape{
 constructor(n){this.n=n;this.ops=[];this.facts=[];this.markers=new Map();this.workloads=[]}
 start(group,description){
  assert(Object.hasOwn(groups,group))
  this.group=group
  this.rooms=new Map()
  this.receiver=null
  this.add('new',{},null,description)
 }
 room(k){
  if(!this.rooms.has(k)){
   const r=new Room(k)
   this.workloads.push(r);this.rooms.set(k,r);assert(this.rooms.size<=6)
  }
  return this.rooms.get(k)
 }
 add(Action,args,expect,note='',parallel=null){
  const id=this.group+'-'+String((this.markers.get(this.group)??0)+1).padStart(3,'0')
  this.markers.set(this.group,(this.markers.get(this.group)??0)+1)
  const err=typeof expect==='string'?expect:''
  assert.notEqual(expect,undefined)
  this.ops.push({ID:id,Action,...args})
  this.facts.push({id,group:this.group,note,error:err,data:err?null:expect,parallel})
  return id
 }
 post(Batch,note){return this.add('post',{Batch},this.room(Batch.Room).post(Batch),note)}
 trim(Room,Rev,note){this.add('trim',{Room,Rev},this.room(Room).trim(Rev),note)}
 status(Room,note){this.add('status',{Room},this.room(Room).status(),note)}
 preview(View,Rev=0,note){this.add('preview',{View,Rev},this.room(View.Room).preview(View,Rev),note)}
 reload(Room,note){
  this.add('reload',{Room},null,note)
  const room=this.room(Room);this.rooms=new Map([[Room,room]])
 }
 open(Room,Batches,Cut){
  const r=this.room(Room)
  for(const b of Batches)assert.equal(typeof r.post(b),'object')
  assert.equal(r.trim(Cut),null)
  this.add('open',{Legacy:{Format:'atelier/1',Room,Batches,Cut}},null,'从旧工作区恢复')
 }
 pull(Query,options={},note=''){
  const p=options.error??this.room(Query.View.Room).page(Query,options)
  const id=this.add('pull',{Query,...(options.source?{Source:options.source}:{})},p,note)
  return {page:p,id}
 }
 connect(View){
  this.receiver=new Receiver(View)
  this.add('connect',{View},null)
 }
 take(p,note,source=''){
  this.add('take',source?{Source:source}:{Page:p},this.receiver.take(p),note)
 }
 pause(note){this.add('pause',{},null,note)}
 discard(){this.receiver.discard();this.add('discard',{},null)}
 look(note){
  this.add('progress',{},this.receiver.progress(),note)
  this.add('display',{},this.receiver.display(),note)
 }
 request(N,Full=false){
  const q=this.receiver.request(N,Full)
  this.add('request',{N,Full},q)
  return q
 }
 trip(Query,N,offset,note){
  const room=this.room(Query.View.Room)
  const End=Query.Until||room.rev
  let count=0,entries=0,last,Next=Query.Cursor
  while(count<N){
   last=room.page(Query,{offset,end:End,previous:Next})
   assert.equal(typeof last,'object')
   assert.equal(this.receiver.take(last),null)
   count++;entries+=last.Rows.length;offset+=last.Rows.length
   Next=last.Next
   if(!Next)break
  }
  const summary={View:Query.View,Base:Query.Base,End,First:Query.Cursor,Next,Files:count,Entries:entries,Remaining:last.Remaining}
  this.add('trip',{Query,N},summary,note)
  return last
 }
 together(Batch,View,N){
  const r=this.room(View.Room),Query=query(View)
  const before=[null,r.preview(View),r.page(Query),r.preview(View)]
  const receipt=r.post(Batch)
  assert.equal(typeof receipt,'object')
  const after=[receipt,r.preview(View),r.page(Query),r.preview(View)]
  before[0]=receipt
  this.add('together',{N,Batch,View,Query},null,'同时重投一张编辑单、预览、取页和保存',Array.from({length:N},(_,i)=>[before[i%4],after[i%4]]))
 }
 supply(Page,N){
  const old=this.receiver.display()
  assert.equal(this.receiver.take(Page),null)
  const next=this.receiver.display()
  this.add('supply',{N,Page},null,'并发送同一页并读展板',Array.from({length:N},(_,i)=>i%2?[old,next]:[null]))
 }
}
