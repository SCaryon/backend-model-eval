import {zone,photo,batch,query,oldCursor,markToken,token,remove} from '../../lab/business/oracle.mjs'
import {read} from '../common.mjs'

const raw=s=>'p2.'+Buffer.from(s).toString('base64url')
const rooms=['river','艺廊/东侧','two rooms']
export function migrate(t){
 const n=t.n,k=rooms[n-1],v=zone(k),ink=zone(k,'ink')
 const q=(c,view=v,limit=1,until=0,base=0)=>query(view,base,until,limit,c)
 const init=(g,s)=>{
  t.start(g,s)
  t.post(batch(k,'A',[...Array(5+n)].map((_,i)=>photo('p'+i,n,'ink',['glass','paper'],i))))
 }
 const pos={Rev:1,Pos:n},valid={View:v,Base:0,End:1,After:pos},current=token(valid),old=oldCursor(v,0,1,n)
 const expect={offset:n,end:1}
 const reject=(s,note)=>t.pull(q(s),{error:'cursor'},note)
 t.start('scope','按现场副本重放换机，首张已经交给旧终端')
 const market=read('workshop/tasks/migrate/incidents/river.json')
 const batches=market.Batches.map(x=>batch(k,x.Ticket,x.Edits.map(({Card:c})=>photo(c.Key,c.Gen,c.Album,c.Labels)),x.Device))
 t.open(k,batches,market.Cut)
 const legacy=oldCursor(ink,0,1,1)
 t.pull(q(legacy,ink,n===1?2:n-1),{offset:1,end:1},'选区中已收 dawn，下一张是 plum')
 t.pull(q(legacy,ink,2,1),{offset:1,end:1})
 t.restart(k)
 t.pull(q(legacy,ink,3),{offset:1,end:1},'换页长和重开工作区不改变位置')
 init('window','换机后用第一次换发的 p2 续页')
 const first=t.pull(q(old),expect)
 t.post(batch(k,'B',[photo('later',1,'ink')]))
 t.pull({...q(''),Limit:100},{source:first.id,offset:n+1,end:1,previous:first.page.Next},'不把换机后的编辑加入已开始的交接')
 t.pull(q(current,v,3),expect)
 t.pull(q(current,v,3,1),expect)
 t.pull(q(current,v,3,2),{error:'cursor'},'显式终点不同')
 init('blank','第一代记录的不限选区标识')
 t.pull(q(old),expect)
 for(const index of [1,2]){
  const parts=[k,'','','0','1',String(n)]
  for(const item of [null,false,0,{}]){
   parts[index]=item;reject(token(parts,'p1.'),'一代数组的各项必须是字符串')
  }
 }
 t.pull(q(old),expect)
 init('fields','零起点合法，丢失的起点不合法')
 t.pull(q(current),expect)
 reject(token({View:v,End:1,After:pos}),'Base 不可省略')
 reject(token({...valid,Base:null}),'Base 不接受空值')
 reject(token({View:v,base:0,End:1,After:pos}),'字段区分大小写')
 reject(token({...valid,View:{Room:k,Album:null}}),'显式空值不同于省略')
 reject(token({...valid,View:{Room:k,Label:null}}))
 reject(token({...valid,View:{Room:k,label:''}}))
 reject(token({...valid,View:{Room:k,Unlisted:''}}))
 reject(token({...valid,After:{Rev:1,pos:n}}))
 reject(token({...valid,After:{...pos,Other:0}}))
 reject(token({...valid,Extra:false}))
 t.pull(q(raw(JSON.stringify({After:pos,End:1,Base:0,View:{Room:k}},null,1))),expect,'可省略选区内两个空筛选条件，允许换序和空白')
 t.pull(q(current),expect)
 init('duplicate','同名成员不能相互覆盖，包含嵌套对象')
 const s=JSON.stringify(valid)
 t.pull(q(current),expect)
 for(const [a,b] of [['"Base":0','"Base":7,"Base":0'],['"End":1','"End":1,"End":1'],['"Album":""','"Album":"X","Album":""'],
 ['"Label":""',String.raw`"La\u0062el":"","Label":""`],['"Rev":1','"Rev":2,"Rev":1'],['"Pos":','"Pos":1,"Pos":']]){
  reject(raw(s.replace(a,b)),'重复成员 '+a)
 }
 t.pull(q(current),expect)
 init('tail','换页长后计算实际剩余数')
 for(const width of [1,2,3,5,100])t.pull(q(current,v,width),expect)
 init('same','换机时保留已收条数')
 t.pull(q(old,v,2),expect)
 for(const bad of ['0','01','+1','-1',' 1',String(5+n),String(6+n)]){
  reject(token([k,'','','0','1',bad],'p1.'))
 }
 t.pull(q(old,v,3),expect)
 init('last','续页位置须对应清单非末项')
 const invalid=markToken(q(''),1,{Rev:1,Pos:5+n})
 reject(invalid,'已到末项，没有下一张')
 reject(markToken(q(''),1,{Rev:1,Pos:63}))
 t.pull(q(markToken(q(''),1,{Rev:1,Pos:4+n})),{offset:4+n,end:1})
 t.start('chain','第一代按筛选后的增量条目计数，移除也算一条')
 const z=zone(k,'','show')
 const card=(id,g=1)=>photo(id,g,'press',['show'])
 t.post(batch(k,1,[card('a'),card('b'),card('c'),card('d')]))
 t.post(batch(k,2,[photo('x',1),remove('a',2),card('b',3),photo('c',3),card('e')]))
 t.post(batch(k,3,[card('after')]))
 t.trim(k,1)
 const cursor=oldCursor(z,1,2,1)
 const second=t.pull(q(cursor,z,1,0,1),{offset:1,end:2})
 t.pull(q(second.page.Next,z,3,0,1),{offset:2,end:2})
 t.pull(q(cursor,v,1,0,1),{error:'cursor'})
 t.pull(q(cursor,z,1,0,0),{error:'cursor'})
 t.restart(k)
 t.pull(q(cursor,z,1,0,1),{offset:1,end:2})
 t.trim(k,2)
 t.pull(q(cursor,z,1,0,1),{error:'gap'})
 t.status(k)
}
