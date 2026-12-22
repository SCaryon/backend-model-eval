import assert from 'node:assert/strict'
import {zone,photo,batch,remove,query,oldCursor,markToken} from '../../lab/business/oracle.mjs'
import {suite as oldSuite} from '../../workshop/business/plan.mjs'
import {grade} from '../../workshop/business/grade.mjs'
import {self} from '../../lab/business/tests.mjs'
import {groups} from './catalog.mjs'
import {transfer} from './transfer.mjs'
import {Story} from './oracle.mjs'
import {base,read,txt,regular} from '../common.mjs'

export function plan(task,n,race=false){
 if(regular.includes(task))return oldSuite(task).plan(n,race)
 assert.equal(task,'undo')
 const t=new Story(task,n)
 const R=['river','秋/画展','space R'][n-1],v=zone(R)
 const make=(ticket,...edits)=>batch(R,ticket,edits)
 const u=(ticket='U',target='B',d='studio',device='desk')=>({Room:R,Device:device,Ticket:ticket,TargetDevice:d,TargetTicket:target})
 const pine=(g,s)=>photo('松',g,'east',['墙','a','墙'],0,s)
 const a=make('A',pine(1,'晨')),b=make('B',pine(2,'夜'),photo('兰',1)),c=make('C',photo('竹',n)),d=make('D',photo('菊',n))
 const first={Rev:2,Added:1,Changed:1,Removed:0,Live:2},fourth={Rev:4,Added:0,Changed:1,Removed:1,Live:2}
 function start(group,note,later=true){
  t.start(group,note);t.post(a)
  assert.deepEqual(t.reversible(b),first)
  if(later)t.post(c)
 }
 function audit(note='核对当前工作区'){
  t.status(R,note);t.preview(v,0,note);t.pull(query(v),{},note)
 }
 start('whole','后续编辑必须保留')
 assert.deepEqual(t.undo(u(),'撤销 B 并保留竹'),fourth)
 t.preview(v,3,'第三版仍可读')
 audit()
 t.pull(query(v,3),{},'增量只影响松和兰')
 start('trim','整理到目标或穿过目标后仍可撤销')
 t.trim(R,n===1?2:3);t.restart(R);t.preview(v,1)
 t.undo(u(),'不能依赖已清除的逐条历史')
 audit()
 start('partial','第二个键改过，不能先写第一个键',false)
 t.post(make('C',photo('兰',2+n)))
 assert.equal(t.undo(u(),'兰已更新，整批失败'),'stale')
 assert.deepEqual(t.room(R).status(),{Head:3,Floor:0,Live:2,Keys:2,Albums:1,Receipts:3,Retained:3})
 audit('松仍为夜，票号 U 未占用')
 t.post(batch(R,'U',[photo('菊',1)],'desk'),'冲突后票号可用')
 t.status(R)
 start('replay','撤销的回执属于当时的版本')
 t.undo(u());t.post(d);t.trim(R,4);t.restart(R)
 assert.deepEqual(t.undo(u(),'重投仍返回第四版和在展两件'),fourth)
 assert.deepEqual(t.reversible(b,'重投原单不重新生效'),first)
 audit()

 start('chain','从第三版展板开始，两次换班并验证增量和全量')
 t.connect(v);t.trip(query(v,0,3,n),6,0);t.look()
 t.trim(R,2);t.restart(R,true);t.preview(v,1)
 assert.deepEqual(t.undo(u()),fourth)
 const delta=t.pull(query(v,3,4)).page.Rows
 assert.deepEqual(delta.map(x=>[x.At.Rev,x.At.Pos,x.Card.Key,x.Card.Gen,x.Erase]),[[4,1,'松',3,false],[4,2,'兰',2,true]])
 assert.equal(delta[0].Card.Title,'晨')
 t.trip(query(v,3,4,1),5,0);t.look('增量恢复松并保留竹')
 const screen=t.receiver.display()
 assert.deepEqual(screen.Cards.map(x=>[x.Key,x.Gen]),[['松',3],['竹',n]])
 t.connect(v);t.trip(query(v,0,4,1),5,0);t.look('与全量一致')
 assert.deepEqual(t.receiver.display(),screen)
 t.post(d);t.trim(R,4);t.restart(R,true)
 assert.deepEqual(t.undo(u()),fourth)
 assert.deepEqual(t.reversible(b),first)
 audit();t.look()
 assert.equal(t.room(R).rev,5);assert.equal(t.room(R).status().Live,3)

 t.start('repeat','同键交错、相册与标签变更、原有移除标记')
 t.post(make('A',pine(5,'初'),remove('旧',3),photo('鹿',8,'north'),photo('云',1)))
 const many=make('B',photo('松',7,'west'),photo('旧',6),remove('松',9),remove('鹿',10),remove('雾',4),photo('松',16,'south'),remove('旧',11),photo('云',3))
 t.reversible(many)
 t.post(make('C',photo('竹',7)))
 t.trim(R,3);t.restart(R)
 t.undo(u(),'以首次出现顺序恢复批前而非中间状态')
 audit()
 for(const view of [v,zone(R,'east'),zone(R,'south'),zone(R,'','墙'),zone(R,'north')])t.pull(query(view,3),{},'核对标记和选区进出')
 t.reload(R)
 for(const [key,gen] of [['松',17],['旧',12],['鹿',11],['雾',5],['云',4]])t.post(make('try'+key,photo(key,gen)),'恢复时也消耗新代数')
 t.status(R)
 t.start('repeat','重写相同内容同样冲突，撤销新编辑不能让旧编辑可撤销')
 t.reversible(b)
 t.reversible(make('again',pine(3,'夜')))
 t.undo(u('U2','again'));t.trim(R,3);t.reload(R)
 t.undo(u());audit()
 t.start('repeat','后续重删同样算操作')
 t.reversible(make('B',remove('空',2)));t.post(make('C',remove('空',3)));t.undo(u())
 t.status(R)
 t.start('repeat','恰好 64 项仍为一个原子批次')
 const wide=make('B',...Array.from({length:64},(_,i)=>photo('W'+i,i+n)))
 t.reversible(wide);t.trim(R,1);t.reload(R);t.undo(u());t.pull(query(v,1));t.status(R)

 t.start('identity','合法票号、作用域、格式与错误优先级')
 for(const field of Object.keys(u()))t.undo({...u(),[field]:' bad'},'标识不合法')
 t.undo(u(),'目标缺失不占用票号');t.post(a);t.undo(u('U','A'))
 t.reversible(a,'普通票不得跨接口重投')
 t.reversible(make('B',photo('无关',2),pine(1,'撞代')),'失败后同票仍可提交')
 t.reversible(b)
 t.post(b,'可撤销票不可改为普通票')
 t.reversible(make('B',photo('兰',1),pine(2,'夜')),'有序内容不同')
 t.reversible(make('B',photo('松',2,'east',['a','墙'],0,'夜'),photo('兰',1)),'标签等价')
 t.undo(u('B','B','studio','studio'))
 t.undo({...u(),Room:'other'})
 t.undo(u());t.undo(u('U','missing'));t.undo(u('V'))
 t.undo(u('V','U','desk'),'撤销票不可被撤销')
 const alias=batch(R,'U',[pine(3,'晨'),remove('兰',2)],'desk')
 t.post(alias,'即使内容恰好等同逆操作也不能跨接口重投')
 t.reversible(alias)
 t.trim(R,3);t.restart(R);t.post(alias);t.reversible(alias);t.post(b);t.reversible(a)
 t.undo(u('U','A'));t.undo(u());t.undo(u('V'));t.undo(u('V','U','desk'))
 t.undo({...u(),TargetDevice:''})
 audit()
 t.start('identity','含分隔符的两个目标和两张撤销单')
 const p=batch(R,'c',[photo('1',1)],'a/b'),q=batch(R,'b/c',[photo('2',1)],'a')
 t.reversible(p);t.reversible(q);t.trim(R,2);t.reload(R)
 const pu=u('y/z','c','a/b','x'),qu=u('z','b/c','a','x/y')
 t.undo(pu);t.preview(v);t.undo(qu);t.undo({...pu,TargetDevice:'a',TargetTicket:'b/c'})
 t.reload(R);t.undo(pu);t.undo(qu);audit()
 t.start('over','最后一项已到 uint64 上限')
 t.reversible(make('B',photo('先',3),photo('极',1)),'末键代数由 Go 端置为最大值',true)
 t.trim(R,1);t.restart(R);t.undo(u(),'不得溢出或者部分执行');t.status(R)
 t.post(make('check',photo('先',4)),'前一个键代数未改变');t.status(R)

 start('parallel','批次只发布一次，读者只见完整状态')
 t.trim(R,2);t.joint(u(),v,race?32:16);t.reload(R);t.undo(u());audit()
 for(const format of [1,2]){
  const {Room,Batches,Cut}=read(base(task)+'/incidents/market.json')
  // The JSON fixture omits zero ranks. Expand Go's zero values before sorting.
  for(const b of Batches)for(const e of b.Edits){
   e.Erase??=false
   e.Card={Rank:0,Labels:[],Title:'',...e.Card}
  }
  t.start('legacy','打开撤销功能引入前的第 '+format+' 代工作区')
  if(format===1)t.open(Room,Batches,Cut)
  else{
   const db=t.room(Room)
   for(const b of Batches)db.post(b)
   db.trim(Cut)
   t.add('old',{Archive:txt(base(task)+'/incidents/market-v2.b64').trim()},null,'无撤销字段的 ATLR 存档')
  }
  const req={...u('back','file:7','press'),Room}
  t.undo(req);t.post(Batches[0]);t.reversible(Batches[1])
  t.reversible(batch(Room,'B',[photo('fog',5)]));t.trim(Room,4);t.restart(Room)
  t.undo({...u('back'),Room});t.preview(zone(Room));t.status(Room)
 }
 t.start('encoding','沿用两种旧交接条格式')
 t.post(make('test',photo('one',1),photo('two',1)))
 for(const c of [oldCursor(v,0,1,1),markToken({View:v,Base:0},1,{Rev:1,Pos:1})]){
  t.pull(query(v,0,0,2,c),{offset:1,end:1})
  for(const x of ['\r','\n'])t.pull(query(v,0,0,2,c.slice(0,6)+x+c.slice(6)),{error:'cursor'})
 }
 return t.build(race)
}

export const suite=t=>({groups:groups(t),grade,plan:(n,race)=>plan(t,n,race),self,transfer:(...args)=>transfer(t,...args)})
