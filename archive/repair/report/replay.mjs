import assert from 'node:assert/strict'
import {read,home,tasks} from '../lib.mjs'

const events={
 folio:[
  ['F003','第一次翻到旧链接','先看第二页，读到石阶和码头，把结果放进缓存。'],
  ['F006','撤回后重开热缓存','石阶被撤回。码头仍需沿用旧标题。缓存命中也要重新核对这次读取时的展示范围。'],
  ['F009','石阶重新发布','旧链接只保留从固定版本到现在一直可见的作品。中途撤回过一次，就不能再回到这张旧书签。'],
  ['F010','从旧链接导出','导出剩余内容时只应包含码头。总数还要包括上一页已经翻过的两件作品。'],
  ['F011','重新打开首页','新首页从当前版本开始，可以看到重新发布的石阶、改名的码头和新增的夜景。']
 ],
 stream:[
  ['pool.cancel','通知三个在途回调','请求停止后，已在工作的三个处理器都应收到取消通知，之后才等它们完成收尾。'],
  ['pool.pending','检查排队票据','此时在途回调还没有放行，排队中的票据应已告知调用方工作停止。'],
  ['pool.first','新会话首次投递','旧回调仍在收尾时，同名订阅已经可以接收工作。首次成功只说明这一刻有路由。'],
  ['pool.second','旧会话退出后再发','放行并等旧会话结束，再向同名订阅投递一次。只有第二次也成功，才说明新路由仍在。'],
  ['board.oldPending','退出时等历史会话','在另一组全局退出事件中，旧会话仍在收尾。此时短等待应返回期限已到，不能提前报告全部退出。']
 ]
}
const labels={tower:'灯塔',garden:'花园',stair:'石阶',pier:'码头',night:'夜景'}
function shown(task,id,rows){
 if(task==='folio'){
  const v=rows.find(r=>r.ID===id).Results[0]
  assert.equal(v.Error,'')
  const a=v.Data.Items.map(x=>labels[x.ID])
  assert(a.every(Boolean))
  return (a.length>2?a.length+' 件作品':a.join('、'))+' · 总数 '+v.Data.Count
 }
 const value=rows.find(r=>r.Key===id).Value
 if(id==='pool.cancel')return value+' 个收到取消'
 const names={ok:id==='board.oldPending'?'提前报已退出':'成功',deadline:id==='board.oldPending'?'等待到期':'等到超时',stopped:'已停止','no-receipt':'没有票据'}
 assert(Object.hasOwn(names,value))
 return names[value]
}
// Both columns come from recorded control executions. Sample coverage uses round one only.
export function replay(d){
 return Object.fromEntries(tasks.map(key=>{
  const raw=['starter','control'].map(s=>JSON.parse(read(home+'/controls/'+key+'-'+s+'/main-1.json.gz').stdout))
  const runs=d.rows.filter(r=>r.task===key&&r.rounds[0]?.checks>0)
  return [key,events[key].map(([id,name,why])=>{
   const [before,after]=raw.map(x=>shown(key,id,x))
   const ok=runs.filter(r=>!r.rounds[0].issues.some(x=>x.id===id))
   return {id,name,why,before,after,n:runs.length,ok:ok.length}
  })]
 }))
}
