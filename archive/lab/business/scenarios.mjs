import assert from 'node:assert/strict'
import {Tape} from './tape.mjs'
import {zone,photo,remove,batch,query,oldCursor,markToken} from './oracle.mjs'
import {shaObj} from '../common.mjs'

const range=(n,f)=>Array.from({length:n},(_,i)=>f(i))
const art=(i,g=1,area='east')=>photo('art/'+i,g,area,['印','A&B','印'],i%3-1,'底片 " '+i+'，\n🌄')
function posts(t){
 t.start('batch','整单接受、重复编号、标签规范化')
 const k='北/棚'+t.n,v=zone(k),k2=k+'#2'
 const edits=[photo('A',3,'east',['cyan','plain','cyan']),photo('B',2)]
 const a=batch(k,'a/21',edits,'mobile')
 t.post(a);t.post({...a,Room:k2})
 t.post(batch(k,'21',[photo('C',3)],'mobile/a'),'两个编号的拼接相同')
 t.post(batch(k,'a/21',[photo('D',1)],'main'))
 t.post({...a,Edits:[{...edits[0],Card:{...edits[0].Card,Labels:['plain','cyan']}},edits[1]]},'标签集合相同应重用回执')
 t.post({...a,Edits:[edits[1],edits[0]]},'交换编辑顺序不是重投')
 t.post(batch(k,'none',[]));t.post(batch(k,'none',[photo('B',1)]))
 t.post(batch(k,'none',[photo('B',4),remove('B',6),photo('B',8)]),'同键多次有效修改')
 t.post(batch(k,'drop',[remove('empty',7),remove('empty',8)]))
 t.post(batch(k,'wrong',[photo('new',1),remove('B',7)]),'失败不能留下前一项')
 t.status(k);t.preview(v);t.preview(zone(k2))
 const gen=11+t.n
 t.post(batch(k,'fix',[photo('extra',1),remove('A',gen),photo('A',gen+1-t.n)]),'同批撤下后写回不更新的代数')
 t.status(k,'整批回滚');t.preview(v)
 t.post(batch(k,'fix',[photo('extra',1),remove('A',gen),photo('A',gen+2)]),'改正后可以复用被拒绝的票号')
 t.post(a,'回放早期票据')
 t.post(batch(k,'new-key',[photo('never',6),remove('never',6)]),'新键同批也要严格递增')
 t.post(batch(k,'boundary',range(64,i=>art((i+t.n)%64))))
 t.post(batch(k,'overflow',range(65,i=>art(i,2))))
 t.status(k);t.preview(v);t.reload(k);t.status(k)
}
function archives(t){
 t.start('history','已移除的键跨越基线、旧格式迁移和重复整理')
 const k='归档'+t.n,v=zone(k)
 const jobs=[
 batch(k,1,[art(1,2),art(2,1),art(3,3)]),
 batch(k,2,[remove('art/1',8),remove('lens',20)]),
 batch(k,3,[art(4,1),art(2,4,'西')]),
 batch(k,4,[art(2,7),remove('art/4',3)])]
 t.open(k,jobs,2)
 t.status(k);t.preview(v,1);t.preview(v,2);t.preview(v,3)
 t.trim(k,1);t.trim(k,5);t.trim(k,2)
 t.post(jobs[0],'基线之前的票号')
 t.reload(k);t.status(k,'基线还要保留撤下的两把键')
 t.post(jobs[1]);t.post({...jobs[0],Edits:[art(1,11)]})
 t.preview(v);t.pull(query(v,2));t.pull(query(v,1))
 t.post(batch(k,'late',[art(1,7)]),'旧代数不能复活已经撤下的作品')
 t.post(batch(k,'empty',[photo('lens',20)]),'无展板记录的删除也有效')
 t.post(batch(k,'late',[art(1,9)]));t.post(batch(k,'empty',[photo('lens',22)]))
 t.trim(k,4);t.reload(k);t.preview(v,4);t.status(k)
 t.trim(k,6);t.reload(k);t.post(jobs[0]);t.status(k)
 t.post(batch(k,'four',[art(4,2)]),'第二次整理后仍拒绝过期操作')
 t.preview(v);t.pull(query(v))
}
function exits(t){
 t.start('delta','按起点、终点及最后离开时的实际标记核对')
 const k='层'+t.n,v=zone(k,'east','印'),east=zone(k,'east'),label=zone(k,'','印')
 const keys=range(7,i=>(i+2*t.n)%7),[a,b,c,d,e,f,g]=keys
 const off=(i,n)=>photo('art/'+i,n,'east',[])
 const away=(i,n)=>photo('art/'+i,n,'west',['印'])
 const drop=(i,n)=>remove('art/'+i,n)
 t.post(batch(k,1,[art(a),art(b),art(c),art(d),away(e,1),off(f,1)]))
 t.post(batch(k,2,[away(a,2),off(b,2),art(c,2),art(e,2),art(g)]))
 t.post(batch(k,3,[away(a,3),art(c,3),off(b,3),away(e,3),drop(g,2)]))
 t.pull(query(v,1),{},'相册外、标签外的后续编辑不改离开时刻')
 t.pull(query(east,1));t.pull(query(label,1))
 t.post(batch(k,4,[art(a,4),away(a,5),drop(a,6),art(f,2),drop(c,4),away(c,5)]))
 t.post(batch(k,5,[drop(b,4),art(b,5),off(b,6),drop(d,2),drop(d,3),art(g,3)]))
 t.post(batch(k,6,[off(b,7),away(c,6),away(d,4),away(f,3)]))
 for(const s of [v,east,label,zone(k,'west'),zone(k)]){
  for(const [base,end] of [[1,6],[2,5],[3,4],[4,6],[5,5],[0,3]])t.pull(query(s,base,end))
 }
 t.trim(k,1);t.reload(k);t.pull(query(v,1),{},'整理后移除位置不漂移')
 t.preview(v);t.preview(east)
}
function paging(t){
 t.start('page','页长变化且上界固定，批内标记不能合并')
 const k='书/'+t.n,v=zone(k,'','印')
 t.post(batch(k,1,range(11,i=>art((i+t.n)%11))))
 t.post(batch(k,2,[art(7,2),art(11),art(2,2),art(12)]))
 const head=t.pull(query(v,0,0,t.n+1))
 t.post(batch(k,3,[art(90),remove('art/9',4)]))
 const q=query(v,0,0,3,head.page.Next)
 t.pull({...q,Cursor:''},{end:2,offset:t.n+1,previous:q.Cursor,source:head.id},'使用真实第一页游标，继续原批次')
 t.pull({...q,View:zone(k)},{error:'cursor'})
 t.pull({...q,Until:3},{error:'cursor'})
 t.pull({...q,Base:1},{error:'cursor'})
 t.pull({...q,Cursor:'n/a'},{error:'cursor'})
 t.pull({...q,Cursor:markToken(q,2,{Rev:1,Pos:63})},{error:'cursor'},'标记不在结果内')
 t.pull({...q,Limit:0},{error:'input'})
 t.trim(k,1);t.reload(k)
 t.pull(q,{end:2,offset:t.n+1},'外部终端生成的有效标记')
 for(const [base,end] of [[0,2],[1,3],[0,3]]){
  const all=t.room(k).changes(v,base,end)
  for(let i=1;i<all.length;i++){
   const item=query(v,base,end,1+(i+t.n)%4)
   item.Cursor=markToken(item,end,all[i-1].At)
   t.pull(item,{offset:i,end})
  }
 }
 t.trim(k,3);t.pull(q,{end:2,offset:t.n+1},'整段已经不可读')
}
function bridge(t){
 t.start('bridge','旧偏移量换新游标')
 const k='夏/幕#'+t.n,v=zone(k,'','印')
 t.open(k,range(7,i=>batch(k,i,[art(i+t.n)])),1)
 const ptr=oldCursor(v,1,6,2)
 t.post(batch(k,10,[remove('art/'+(t.n+2),10),art(42)]))
 const q=query(v,1,0,2,ptr)
 t.pull(q,{offset:2,end:6},'未显式填终点也要完成旧版交接单')
 const fixed=t.pull({...q,Until:6},{offset:2,end:6},'显式指定原终点')
 t.pull(query(v,1,0,1),{end:6,offset:4,previous:fixed.page.Next,source:fixed.id},'换成新游标后按原范围读完')
 t.pull({...q,View:zone(k)},{error:'cursor'})
 t.pull({...q,Until:7},{error:'cursor'})
 t.pull({...q,Cursor:oldCursor(v,1,6,5),Until:6},{error:'cursor'})
 t.reload(k);t.pull(query(v,0,0,3,oldCursor(v,0,4,1)),{offset:1,end:4})
 t.trim(k,5);t.pull(q,{offset:2,end:6})
}

function terminal(t){
 t.start('terminal','用独立制作的合法交接页检查展板，隔离服务端翻页影响')
 const k='终端'+t.n,v=zone(k),r=t.room(k)
 r.post(batch(k,1,range(7,i=>art(i+t.n))))
 const first=r.page(query(v,0,1,2)),second=r.page(query(v,0,1,2,first.Next),{offset:2})
 const third=r.page(query(v,0,1,8,second.Next),{offset:4})
 t.connect(v);t.take(second,'不能跳过第一页');t.request(2)
 t.take(first);t.take(first);t.look('还未收齐时不提前展示')
 t.request(5,true);t.request(2)
 t.take(third,'中间漏送一页');t.look()
 t.pause();t.take(first);t.take(second);t.pause();t.look()
 t.take(third);t.look();t.take(third)
 t.pause();t.take(third,'关机后重送原样尾页应确认成功');t.look()
 r.post(batch(k,2,[art(t.n,3,'北'),remove('art/'+(t.n+1),7),art(80)]))
 const delta=r.page(query(v,1,2,20))
 t.take(delta);t.pause();t.take(delta,'单页增量在重开后也允许原样重投')
 t.look();t.take(first,'终点不得倒退')
 r.post(batch(k,3,[art(11),art(12),art(13),art(14)]))
 const partial=r.page(query(v,2,3,1))
 t.take(partial);t.pause();t.discard();t.look()
 t.take(r.page(query(v,2,3,8,partial.Next),{offset:1}),'主动放弃后拒绝续传')
 t.take(r.page(query(zone(k,'北'),2,3,5)),'错选区')
 t.take(r.page(query(v,0,3,90)));t.look()
 r.post(batch(k,4,[remove('other',1)]))
 t.take(r.page(query(v,3,4,1)),'空变更也推进完成版本')
 t.look()
}
function journey(t){
 t.start('journey','工作区迁移、接收中断并跨趟完成后核对实物')
 const k='field'+t.n,v=zone(k,'','印')
 const initial=range(5,i=>batch(k,'b'+i,[art(i)]))
 t.open(k,initial,2);t.connect(v)
 const q=t.request(2)
 t.trip(q,1,0,'第一次只带回一个文件');t.look();t.pause()
 t.post(batch(k,7,[art(1,4,'south'),remove('art/0',6),art(6),art(7)]))
 t.reload(k)
 const last=t.trip(t.request(2),2,2,'分趟接收，同步期间工作区已经更新')
 t.look();t.take(last)
 t.trip(t.request(1),4,0,'交付含四条记录的新批次')
 t.look('展板应切换到第六版');t.preview(v)
 t.discard();t.trip(t.request(20,true),1,0,'现场用整单重新对齐')
 t.look();t.preview(v)
 const rr=t.room(k)
 t.post(batch(k,8,[art(6,5)]))
 const d=t.pull(query(v,6))
 t.take(d.page,'读取真实单页增量并经文件交接',d.id);t.look();t.pause()
 t.take(d.page,'重启后重新送达同一份真实文件',d.id)
 t.look();t.preview(v)
 assert.deepEqual(rr.preview(v),t.receiver.display())
}
function large(t){
 t.start('size','512 版工作区，多次跨基线取页')
 const k='多轮'+t.n,v=zone(k),v2=zone(k,'east','印'),initial=[]
 const mul=[1,3,5][t.n-1]
 for(let i=0;i<512;i++){
  const edits=range(8,j=>{
   const index=(i*8+j)*mul%512,gen=1+Math.floor(i/64)
   if(gen>=2&&(index+gen+t.n)%11===0)return remove('art/'+index,gen)
   return art(index,gen,(i+j+gen)%4===0?'blue':'east')
  })
  const b=batch(k,'edit-'+i,edits,'index/'+i%7)
  if(i<3)initial.push(b)
  t.post(b)
  if([63,224,403].includes(i)){
   t.status(k);t.pull(query(v2,0,0,87));t.trim(k,i-31);t.reload(k)
  }
 }
 t.status(k);t.preview(v2,403);t.preview(v,512)
 t.pull(query(v,403,0,94));t.pull(query(v2,381,409));t.pull(query(v2,350,400))
 t.pull(query(v,0,402));t.pull(query(v,509))
 for(const b of initial)t.post(b)
 t.trim(k,512);t.reload(k);t.status(k);t.preview(v)
}
function overlap(t){
 t.start('shared','每次读取只能对应一次完整的提交或展板切换')
 const k='共享'+t.n,v=zone(k)
 t.post(batch(k,1,[art(0),art(1)]));t.connect(v)
 const r=t.room(k)
 for(let i=2;i<=6;i++){
  const b=batch(k,i,range(7,j=>art((j+t.n)%7,i,i%2?'north':'east')))
  t.together(b,v,32)
  t.status(k);t.post(b);t.preview(v)
  const p=r.page(query(v,i===2?0:i-1))
  t.supply(p,32)
  t.look('多个送达只应用一次')
 }
}
export function plan(n,race=false){
 assert([1,2,3].includes(n))
 const t=new Tape(n)
 for(const fn of [posts,archives,exits,paging,bridge,terminal,journey,large,overlap])fn(t)
 assert.equal(t.ops.length,t.facts.length)
 assert.equal(new Set(t.ops.map(o=>o.ID)).size,t.ops.length)
 const edits=t.workloads.map(r=>Array.from(r.entries.values()).reduce((a,b)=>a+b.length,0))
 const maxEdits=Math.max(...edits)
 assert.equal(maxEdits,4096)
 const input={Ops:t.ops}
 const meta={n,race,points:t.ops.length,observations:t.facts.reduce((a,c)=>a+(c.parallel?.length??1),0),
  maxEdits,maxRevs:Math.max(...t.workloads.map(r=>r.rev)),maxKeys:Math.max(...t.workloads.map(r=>r.last.size)),maxSimultaneous:32,
  groups:Object.fromEntries(t.markers),input:shaObj(input),expect:shaObj(t.facts)}
 return {input,facts:t.facts,meta,signature:shaObj(meta)}
}
