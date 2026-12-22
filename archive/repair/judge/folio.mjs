// Independent model: materialize the sequence of whole album editions, then intersect visible ID sets.
import assert from 'node:assert/strict'
import {isDeepStrictEqual as eq} from 'node:util'
export const folioLabels={legacy:'旧书签与错误返回',page:'排序与分页',frozen:'旧标题和选择范围',memo:'热缓存撤回',
 gap:'撤回与重新发布',member:'用户资格变更',scope:'整本与单件范围',atomic:'原子批次与档案成本',export:'导出与总数',parallel:'并发一致性'}
const item=(ID,Rank,Scope='everyone',Title='初版 '+ID)=>({ID,Rank,Scope,Title})
const seat=(User,Joined)=>({User,Joined})
const batch=(Items=[],Memberships=[],Scope='')=>({Items,Memberships,Scope})
const album='amber',id='薰衣草', account='访客:1'
const allowed=(s,owner,m)=>s==='everyone'||(s==='owner'&&owner)||(s==='circle'&&(owner||m))
const order=(x,y)=>y.Rank-x.Rank||Buffer.compare(Buffer.from(x.ID),Buffer.from(y.ID))
const encode=(prefix,a)=>prefix+'.'+Buffer.from(JSON.stringify(a)).toString('base64url')
const old=(Album,Viewer,Rev,Skip=0)=>encode('a',{Album,Viewer,Rev,Skip})
const keyOf=(q,revision,r)=>({s:q.Album,a:q.Viewer,r:revision,k:r.ID,p:r.Rank})
const card=({ID,Rank,Title})=>({ID,Title,Rank})
function change(versions,{Items,Memberships,Scope}){
 const e=structuredClone(versions.at(-1)??{rows:new Map(),seats:new Set(),scope:'everyone'})
 for(const w of Items)e.rows.set(w.ID,w)
 for(const m of Memberships)m.Joined?e.seats.add(m.User):e.seats.delete(m.User)
 if(Scope)e.scope=Scope
 versions.push(e)
}
function predict(versions,q,rev,start,download){
 const source=versions[rev-1]
 const rows=[...source.rows.values()].sort(order)
 const owner=q.Album===q.Viewer
 let visible=new Set(rows.map(r=>r.ID))
 for(const e of versions.slice(rev-1)){
  const member=e.seats.has(q.Viewer)
  if(!allowed(e.scope,owner,member)){visible.clear();break}
  for(const key of visible)if(!allowed(e.rows.get(key).Scope,owner,member))visible.delete(key)
 }
 const candidates=rows.slice(start).filter(w=>visible.has(w.ID))
 const list=download?candidates:candidates.slice(0,q.Limit)
 const next=list.length<candidates.length?keyOf(q,rev,list.at(-1)):null
 return {Items:list.map(card),Count:visible.size,Revision:rev,Next:next}
}
export function folioPlan(repeat=1){
 const input=[],expected=[],books=new Map()
 const book=n=>{if(!books.has(n))books.set(n,[]);return books.get(n)}
 const post=(op,group,expect)=>{
  op.ID='F'+String(input.length+1).padStart(3,'0')
  input.push(op);expected.push({id:op.ID,group,...expect})
  return op.ID
 }
 function edit(name,b){
  const versions=book(name);change(versions,b)
  return post({Mode:'write',Request:{Album:name},Change:b},'legacy',{revision:versions.length,threads:0})
 }
 function ask(group,name,opts={}){
  const {viewer='',limit=3,skip=0,rev,via,err,after,exp=false,reader=0,threads=1,modify=false,race}=opts
  const v=book(name)
  const q={Album:name,Viewer:viewer,Limit:limit,After:after??(rev&&!via?old(name,viewer,rev,skip):'')}
  const op={Mode:exp?'export':'browse',Request:q,Reader:reader,Threads:threads,From:via??'',Modify:modify}
  const want=()=>predict(v,q,rev??v.length,skip,exp)
  const possible=err?[]:[want()]
  if(race){op.Change=race;change(v,race);possible.push(want())}
  return post(op,group,{revision:race?v.length:0,threads,possible,error:err??''})
 }
 const A=album,B='anna:合辑',C='timeline',D='private',E='parallel'
 const set=[item('tower',9),item('garden',8),item('stair',7),item('pier',6)]
 edit(A,batch(set))
 const first=ask('page',A,{limit:2})
 const f={via:first,rev:1,skip:2,limit:2}
 ask('memo',A,{...f,modify:true})
 ask('memo',A,f)
 edit(A,batch([item('stair',7,'removed'),item('pier',30,'everyone','二版'),item('night',0)]))
 ask('memo',A,f)
 ask('frozen',A,{...f,reader:1})
 edit(A,batch([item('stair',9,'everyone','雨天石阶')]))
 ask('gap',A,{...f,reader:2})
 ask('export',A,{...f,exp:true,limit:0})
 ask('page',A,{limit:50})
 ask('legacy',A,{rev:1,skip:2,limit:1})
 ask('legacy',A,{rev:1,skip:4,limit:1,exp:true})
 ask('legacy',A,{err:'ErrLink',viewer:'x',via:first})
 ask('legacy',A,{err:'ErrLink',after:'a.bad'})
 ask('legacy',A,{err:'ErrLink',after:old(A,'',99)})
 ask('legacy',A,{err:'ErrLimit',limit:51})
 ask('legacy','unknown',{err:'ErrMissing'})
 ask('legacy','',{err:'ErrInput'})
 edit(B,batch([item('a',9),item('b',8,'circle'),item('c',7,'owner'),item(id,9,'circle')],[seat(account,true)]))
 ask('legacy',B,{via:first,err:'ErrLink'})
 for(const viewer of ['',account,B,'other'])ask('member',B,{viewer,limit:5})
 const pinned={viewer:account,rev:1,limit:1,skip:1}
 ask('member',B,pinned)
 edit(B,batch([item('a',3,'everyone','替代内容')],[seat(account,false),seat('other',true)]))
 ask('member',B,pinned)
 edit(B,batch([],[seat(account,true)]))
 for(const viewer of ['',account,B,'other']){
  ask('member',B,{viewer,rev:1,limit:5,reader:2})
  ask('member',B,{viewer,rev:1,exp:true})
 }
 ask('member',B,{viewer:account,limit:4})
 // Many sparse windows, ties, changes beyond the initial storage block.
 const pool=Array.from({length:53},(_,n)=>item('w:'+String(n).padStart(2,'0'),80-Math.floor(n/4),n%5===0?'everyone':'circle'))
 edit(C,batch(pool))
 const chain=ask('page',C,{limit:2})
 let curr=chain
 for(const [skip,limit] of [[6,3],[21,2],[31,2],[41,3]]){
  curr=ask('page',C,{via:curr,rev:1,skip,limit,reader:limit%3})
 }
 for(let n=0;n<16+repeat;n++){
  const i=(n*7+repeat)%50
  const p=pool[i]
  edit(C,batch([{...p,Title:'later '+n,Rank:-n}],[seat('note'+n,true)]))
 }
 edit(C,batch([item('w:10',400,'removed'),item('w:50',2,'owner')]))
 for(let n=0;n<13;n++)edit(C,batch([item('new'+n,800+n)]))
 edit(C,batch([item('w:10',400),item('w:50',1)]))
 for(const skip of [0,6,20,45,52]){
  ask('atomic',C,{rev:1,skip,limit:4})
  ask('export',C,{rev:1,skip,exp:true,limit:1})
 }
 ask('atomic',C,{via:chain,rev:1,skip:6,limit:5})
 ask('atomic',C,{rev:18+repeat,limit:50})
 edit(D,batch([item('x',0),item('a:1',0),item('中',-3,'owner')]))
 edit(D,batch([item('x',0,'circle')],[seat(account,true)],'circle'))
 edit(D,batch([item('x',1,'everyone')],[seat(account,false)],'everyone'))
 for(const viewer of [account,'',D])ask('atomic',D,{viewer,rev:1,limit:10})
 edit(D,batch([],[],'owner'))
 edit(D,batch([],[],'everyone'))
 for(const viewer of [account,'',D])ask('scope',D,{viewer,rev:1,limit:10})
 edit(D,batch([],[],'removed'))
 edit(D,batch([],[],'everyone'))
 ask('scope',D,{viewer:D,rev:1,limit:50})
 ask('scope',D,{viewer:D,rev:7,limit:50})
 // Different albums with the same keys can share one Reader.
 edit('a:b',batch([item('a:1',0,'everyone','right')]))
 edit('a',batch([item('a:1',0,'everyone','left')]))
 ask('memo','a:b',{viewer:'c'})
 ask('memo','a',{viewer:'b:c'})
 edit(E,batch(pool.slice(0,30),[seat(account,true)]))
 for(let i=0;i<6;i++){
  const n=i*5
  const delta=batch([item(pool[n].ID,400,'removed')],[seat('u'+i,true)])
  ask('parallel',E,{rev:1,viewer:account,limit:7,threads:24,race:delta})
  ask('parallel',E,{rev:1,viewer:account,limit:7,threads:12,exp:i%2===0})
  ask('parallel',E,{viewer:account,limit:4,threads:8})
 }
 return {input,expected}
}
function compare(out,x){
 if(out.Error!==x.error)return '错误返回'
 if(x.error)return null
 const r=out.Data
 if(!r||!Array.isArray(r.Items)||typeof r.Next!=='string')return '响应结构'
 const comparable=x.possible.filter(w=>eq(w.Items,r.Items)&&w.Revision===r.Revision&&w.Count===r.Count)
 if(!comparable.length){
  if(x.possible.every(w=>w.Count!==r.Count))return '总数'
  return '作品范围、标题或顺序'
 }
 let link=null
 if(r.Next){
  if(!r.Next.startsWith('b.'))return '新书签格式'
  try{link=JSON.parse(Buffer.from(r.Next.slice(2),'base64url').toString())}catch{return '新书签格式'}
 }
 return comparable.some(w=>eq(link,w.Next))?null:'下一页'
}
export function gradeFolio(out,plan){
 assert(Array.isArray(out)&&out.length===plan.expected.length,'incomplete folio trace')
 const checks=[]
 for(const [i,x] of plan.expected.entries()){
  const r=out[i]
  assert.equal(r.ID,x.id)
  assert(Number.isSafeInteger(r.Reads)&&r.Reads>=0)
  assert.equal(r.Results?.length??0,x.threads)
  const errors=[]
  if(r.Problem||r.Applied!==x.revision)errors.push(r.Problem||'提交版本')
  if(r.Reads>x.threads*3)errors.push('正文读取超预算')
  if(x.threads)for(const observed of r.Results){
   const note=compare(observed,x)
   if(note&&!errors.includes(note))errors.push(note)
  }
  checks.push({id:x.id,group:x.group,n:x.threads,reads:r.Reads,errors})
 }
 return checks
}
