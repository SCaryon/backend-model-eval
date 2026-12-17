import assert from 'node:assert/strict'
import {gradeFolio} from '../../repair/judge/folio.mjs'
import {shaObj} from '../common.mjs'

export const folioGroups={edits:'历史批次',warm:'跨批次缓存',continuity:'撤回后重发',roles:'成员和整本可见范围',
 pages:'新旧游标与完整分页',download:'导出总数',archive:'长历史与读取预算',concurrent:'并发编辑一致性',split:'跨合辑与用户'}
const item=(ID,Rank,Scope='everyone',Title='初稿 '+ID)=>({ID,Rank,Scope,Title})
const edit=(Items=[],Memberships=[],Scope='')=>({Items,Memberships,Scope})
const user=(User,Joined)=>({User,Joined})
const sorting=(a,b)=>b.Rank-a.Rank||Buffer.compare(Buffer.from(a.ID),Buffer.from(b.ID))
const legacy=(Album,Viewer,Rev,Skip)=>'a.'+Buffer.from(JSON.stringify({Album,Viewer,Rev,Skip})).toString('base64url')
const allowed=(s,owner,member)=>s==='everyone'||s==='owner'&&owner||s==='circle'&&(owner||member)
const materialize=(list,b)=>{
 const prev=list.at(-1)
 const rows=new Map(prev?.rows??[]),seats=new Set(prev?.seats??[])
 assert(b.Items.length<=100&&b.Memberships.length<=32)
 assert.equal(new Set(b.Items.map(w=>w.ID)).size,b.Items.length)
 assert.equal(new Set(b.Memberships.map(w=>w.User)).size,b.Memberships.length)
 for(const entry of b.Items)rows.set(entry.ID,entry)
 for(const m of b.Memberships)m.Joined?seats.add(m.User):seats.delete(m.User)
 assert(rows.size<=300&&list.length<256)
 list.push({rows,seats,scope:b.Scope||prev?.scope||'everyone'})
}
// A full version history on the host. No application filtering or pagination helpers are reused.
function page(log,album,viewer,version,offset,size,all){
 const rows=[...log[version-1].rows.values()].sort(sorting)
 assert(offset>=0&&offset<=rows.length)
 const owner=album===viewer
 const pages=log.slice(version-1)
 const admitted=w=>pages.every(p=>{
  const member=p.seats.has(viewer)
  return allowed(p.scope,owner,member)&&allowed(p.rows.get(w.ID).Scope,owner,member)
 })
 const keep=rows.map(admitted)
 const visible=rows.slice(offset).filter((_,i)=>keep[offset+i])
 const shown=all?visible:visible.slice(0,size)
 const tail=shown.at(-1)
 const token=visible.length>shown.length?{s:album,a:viewer,r:version,k:tail.ID,p:tail.Rank}:null
 return {data:{Count:keep.filter(Boolean).length,Items:shown.map(({ID,Title,Rank})=>({ID,Title,Rank})),Revision:version,Next:token},
  next:tail?rows.indexOf(tail)+1:null}
}
const cache=new Map()
export function folio(n){
 if(cache.has(n))return cache.get(n)
 assert([1,2,3].includes(n))
 const input=[],expected=[],logs=new Map(),links=new Map()
 const book='老街:α',m='读者:早',late='读者:晚'
 const history=k=>{if(!logs.has(k))logs.set(k,[]);return logs.get(k)}
 const push=(op,x)=>{
  const id='L'+String(input.length+1).padStart(3,'0')
  input.push({...op,ID:id});expected.push({id,...x});return id
 }
 function write(b,album=book){
  const v=history(album)
  materialize(v,b)
  push({Mode:'write',Request:{Album:album},Change:b},{group:'edits',revision:v.length,threads:0})
 }
 function ask(group,{album=book,viewer=m,rev,skip=0,size=7,reader=0,from='',download=false,threads=1,change,modify=false}={}){
  const log=history(album)
  if(from){
   const p=links.get(from)
   assert(p&&p.viewer===viewer&&p.album===album)
   rev=p.rev;skip=p.offset
  }
  const version=rev??log.length
  assert(size>=1&&size<=50&&threads<=32&&(!change||rev))
  const req={Album:album,Viewer:viewer,Limit:download?0:size,After:rev&&!from?legacy(album,viewer,version,skip):''}
  const answer=()=>page(log,album,viewer,version,skip,size,download)
  const first=answer(),possible=[first.data]
  if(change){materialize(log,change);possible.push(answer().data)}
  const id=push({Mode:download?'export':'browse',Request:req,Reader:reader,Threads:threads,From:from,Modify:modify,...(change?{Change:change}:{})},
   {group,threads,revision:change?log.length:0,possible,error:''})
  if(!change&&first.data.Next)links.set(id,{rev:version,offset:first.next,album,viewer})
  return id
 }
 const special=['a:零','a','相册','䷀','🎞','é','e\u0301','A','a/1','a:1']
 const key=i=>special[i]??'w'+String(i).padStart(3,'0')
 const original=Array.from({length:300},(_,i)=>item(key(i),i<12?900-i:240-Math.floor((i-12)/7),
  i===9||i===11?'circle':i>=100&&i%5===0?'circle':i>=100&&i%17===0?'owner':'everyone'))
 const members=Array.from({length:30},(_,i)=>user('旁观者'+i,i%2===0))
 write(edit(original.slice(0,100),[user(m,true),user(late,true),...members]))
 write(edit(original.slice(100,200)))
 write(edit(original.slice(200)))
 const link=ask('pages',{size:3})
 const hot={from:link,size:9}
 ask('warm',{...hot,modify:true})
 ask('warm',hot)
 write(edit([item(key(5),1000,'removed'),item(key(8),-4,'everyone','新标题')]))
 ask('warm',hot)
 ask('continuity',{...hot,reader:1})
 write(edit([item(key(5),900,'everyone','再发布')]))
 ask('continuity',{...hot,reader:2})
 ask('download',{from:link,download:true})
 write(edit([],[user(late,false)]))
 write(edit([],[user(late,true)]))
 ask('roles',{viewer:late,rev:3,size:20})
 ask('roles',{viewer:book,rev:3,size:20})
 // Switch the member and item state together on a block boundary. The item is continuously visible.
 const swap='换组'
 write(edit([item(key(6),10,'circle')],[user(swap,true)]))
 write(edit([item(key(6),12,'everyone')],[user(swap,false)]))
 ask('roles',{viewer:swap,rev:3,size:17})
 // Vary offsets and edits at block boundaries. Preserve a long stable prefix for cross-page checks.
 for(let version=10;version<=255;version++){
  const i=30+(version*37+n*17)%270
  const group=[item(key(i),((version*29)%200)-100,version%7===0?'removed':version%5===0?'circle':'everyone','版本 '+version)]
  if(version%23===0)group.push(item(key(22),300,version%46?'removed':'everyone'))
  const membership=version%8===0?[user(late,version%24!==0)]:[]
  write(edit(group,membership))
  if([16,63,128,193,248,255].includes(version)){
   ask('archive',{rev:3,skip:n+version%8,size:13,reader:version%3})
   ask('archive',{rev:version-7,viewer:late,skip:5,size:17})
   ask('roles',{rev:3,viewer:'',skip:11,size:23})
  }
 }
 ask('archive',{rev:3,size:1,threads:4})
 // One final commit races the old link. Each response must belong to one committed snapshot.
 ask('concurrent',{from:link,size:8,threads:32,change:edit([item(key(4),0,'removed'),item(key(7),7,'removed')])})
 ask('concurrent',{rev:253,size:6,threads:32})
 ask('continuity',hot)
 ask('download',{rev:3,skip:27,download:true})
 ask('download',{rev:3,skip:300,download:true})
 ask('download',{rev:248,skip:140,download:true,viewer:book})
 for(const viewer of [m,late,book,'']){
  let cursor=ask('pages',{viewer,rev:3,size:11+n}),j=0
  while(links.has(cursor)){
   cursor=ask('pages',{viewer,from:cursor,size:[43,29,18][j%3],reader:(j+1)%3})
   assert(++j<33)
  }
 }
 ask('archive',{rev:1,size:50,viewer:book})
 ask('archive',{rev:256,size:50,viewer:book})
 // Two distinct (album, viewer) pairs with identical simple concatenations.
 for(const [album,viewer] of [['夏:湖','岸'],['夏','湖:岸']]){
  write(edit([item('a',1,'everyone',album),item('b',2)]),album)
  ask('split',{viewer,album})
  write(edit([],[],'owner'),album)
  write(edit([],[],'everyone'),album)
  ask('roles',{viewer,album,rev:1})
  ask('split',{viewer,album})
 }
 const meta={versions:history(book).length,items:history(book).at(-1).rows.size,readers:Math.max(...input.map(x=>x.Threads??0)),
  reads:expected.reduce((s,w)=>s+w.threads,0),edits:input.filter(x=>x.Change).length}
 assert.equal(meta.versions,256);assert.equal(meta.items,300);assert.equal(meta.readers,32)
 const result={input,expected,meta,signature:shaObj({input,expected,meta})}
 cache.set(n,result)
 return result
}
export const inspectFolio=(out,plan)=>gradeFolio(out,plan).map(x=>({...x,key:x.id}))
