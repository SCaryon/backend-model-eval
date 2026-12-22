// Independent host oracle. Keep complete versions, all key histories and
// original request bodies. No Go archive, projection or cursor code is linked.
import assert from 'node:assert/strict'
import {isDeepStrictEqual} from 'node:util'

export const cmp=(a,b)=>Buffer.compare(Buffer.from(a),Buffer.from(b))
export const zone=(Room,Album='',Label='')=>({Room,Album,Label})
export const photo=(Key,Gen,Album='east',Labels=['wall'],Rank=0,Title=Key+' '+Gen)=>({Erase:false,Card:{Key,Gen,Album,Rank,Title,Labels}})
export const remove=(Key,Gen)=>({Erase:true,Card:{Key,Gen,Album:'',Rank:0,Title:'',Labels:[]}})
export const batch=(Room,Ticket,Edits,Device='studio')=>({Room,Device,Ticket:String(Ticket),Edits})
export const query=(View,Base=0,Until=0,Limit=100,Cursor='')=>({View,Base,Until,Limit,Cursor})
export const token=(obj,prefix='p2.')=>prefix+Buffer.from(JSON.stringify(obj)).toString('base64url')
export const oldCursor=(v,b,e,n)=>token([v.Room,v.Album,v.Label,String(b),String(e),String(n)],'p1.')
export const markToken=({View,Base},End,After)=>token({View,Base,End,After})
const inView=(entry,v)=>!!entry&&!entry.Erase&&(!v.Album||entry.Card.Album===v.Album)&&(!v.Label||entry.Card.Labels.includes(v.Label))
const normalized=c=>({...c,Labels:[...new Set(c.Labels)].sort(cmp)})
const live=m=>[...m.values()].filter(r=>!r.Erase)
export const sheet=(View,Rev,cards)=>{
 const Cards=cards.slice().sort((a,b)=>cmp(a.Album,b.Album)||a.Rank-b.Rank||cmp(a.Key,b.Key))
 const Sections=[]
 for(const c of Cards){
  if(Sections.at(-1)?.Album!==c.Album)Sections.push({Album:c.Album,First:c.Key,Count:0})
  Sections.at(-1).Count++
 }
 return {View,Rev,Cards,Sections}
}
export class Room{
 constructor(id){this.id=id;this.floor=0;this.snapshots=[new Map()];this.orders=[];this.entries=new Map()}
 get rev(){return this.orders.length}
 get last(){return this.snapshots.at(-1)}
 post(b){
  assert.equal(b.Room,this.id)
  if(!b.Edits.length||b.Edits.length>64||b.Edits.some(x=>!x.Card.Key||!x.Card.Gen||(!x.Erase&&!x.Card.Album)))return 'input'
  const edits=b.Edits.map(e=>({...e,Card:normalized(e.Card)}))
  const prior=this.orders.find(o=>o.Device===b.Device&&o.Ticket===b.Ticket)
  if(prior)return isDeepStrictEqual(edits,prior.edits)?prior.receipt:'reused'
  const next=new Map(this.last),Rev=this.rev+1,history=[]
  const receipt={Rev,Added:0,Changed:0,Removed:0,Live:0}
  for(const [i,e] of edits.entries()){
   const prev=next.get(e.Card.Key)
   if(prev&&prev.Card.Gen>=e.Card.Gen)return 'stale'
   if(prev&&!prev.Erase)receipt[e.Erase?'Removed':'Changed']++
   else if(!e.Erase)receipt.Added++
   const current={...e,At:{Rev,Pos:i+1}}
   next.set(e.Card.Key,current);history.push(current)
  }
  receipt.Live=live(next).length
  this.orders.push({Device:b.Device,Ticket:b.Ticket,receipt,edits})
  this.snapshots.push(next)
  for(const entry of history){
   const k=entry.Card.Key
   if(!this.entries.has(k))this.entries.set(k,[])
   this.entries.get(k).push(entry)
  }
  assert(this.rev<=512&&next.size<=512)
  return receipt
 }
 trim(rev){
  if(rev<this.floor||rev>this.rev)return 'gap'
  this.floor=rev;return null
 }
 status(){
  const active=live(this.last)
  return {Head:this.rev,Floor:this.floor,Live:active.length,Keys:this.last.size,Albums:new Set(active.map(x=>x.Card.Album)).size,Receipts:this.orders.length,Retained:this.rev-this.floor}
 }
 preview(v,rev=0){
  rev=rev||this.rev
  if(rev<this.floor||rev>this.rev)return 'gap'
  return sheet(v,rev,[...this.snapshots[rev].values()].filter(x=>inView(x,v)).map(x=>x.Card))
 }
 changes(v,b,e){
  const start=this.snapshots[b],end=this.snapshots[e],items=[]
  for(const [key,chain] of this.entries){
   const before=start.get(key),after=end.get(key)
   if(before===after)continue
   if(inView(after,v))items.push(after)
   else if(inView(before,v)){
    // The record right after the last observed visible state is the exit.
    const i=chain.findLastIndex(r=>r.At.Rev<=e&&inView(r,v))
    const leave=chain[i+1]
    assert(leave&&leave.At.Rev>b&&leave.At.Rev<=e)
    items.push({...remove(key,leave.Card.Gen),At:leave.At})
   }
  }
  return items.sort((x,y)=>x.At.Rev-y.At.Rev||x.At.Pos-y.At.Pos)
 }
 page(q,{offset=0,end=q.Until||this.rev,previous=q.Cursor}={}){
  const {Base,View,Limit}=q
  if(Limit<1||Limit>100||!View.Room)return 'input'
  if(end>this.rev||end<this.floor||Base>end||(Base&&Base<this.floor))return 'gap'
  const rows=this.changes(View,Base,end)
  if(offset&&offset>=rows.length)return 'cursor'
  const Rows=rows.slice(offset,offset+Limit),Remaining=rows.length-offset-Rows.length
  return {View,Base,End:end,Start:previous,Next:Remaining?markToken(q,end,Rows.at(-1).At):'',Remaining,Rows}
 }
}
export class Receiver{
 constructor(view){
  this.view=view;this.rev=0;this.cards=new Map();this.discard()
 }
 discard(){this.parts=[];this.last=null}
 display(){return sheet(this.view,this.rev,Array.from(this.cards.values()))}
 progress(){
  const p=this.parts.at(-1)
  return {Rev:this.rev,Staging:!!p,Base:p?.Base??0,End:p?.End??0,Cursor:p?.Next??'',
   Received:this.parts.reduce((a,c)=>a+c.Rows.length,0),Remaining:p?.Remaining??0}
 }
 request(limit,full=false){
  if(full&&this.parts.length)return 'order'
  const prev=this.parts.at(-1)
  return query(this.view,full?0:prev?.Base??this.rev,prev?.End??0,limit,prev?.Next??'')
 }
 take(p){
  if(isDeepStrictEqual(this.last,p))return null
  const prev=this.parts.at(-1)
  if(!isDeepStrictEqual(this.view,p.View)||p.End<this.rev)return 'order'
  if(!prev&&(p.Start||p.Base&&p.Base!==this.rev))return 'order'
  if(prev&&(p.Start!==prev.Next||p.Base!==prev.Base||p.End!==prev.End||prev.Remaining!==p.Rows.length+p.Remaining))return 'order'
  this.last=p;this.parts.push(p)
  if(p.Next)return null
  if(!p.Base)this.cards.clear()
  for(const part of this.parts)for(const r of part.Rows){
   if(r.Erase)this.cards.delete(r.Card.Key)
   else this.cards.set(r.Card.Key,r.Card)
  }
  this.rev=p.End;this.parts=[]
  return null
 }
}
