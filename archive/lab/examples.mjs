import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {at,read,root,hash,request} from './common.mjs'
import {variants} from './business/reference.mjs'
import {controls} from './business/calibrate.mjs'
import {plan} from './business/scenarios.mjs'
import {grade} from './business/grade.mjs'
import {locked} from './runtime/observe.mjs'

const source='dcheck-starter',run='main-1'
const file=root+'/examples.json'
export const examples={
 batch:{id:'batch-016',title:'同一代不能撤下后又上架',detail:'一次操作先撤下 A 的第 12 代，随后又把同一代放回展板。',before:'接受整批',after:'整批拒绝',why:'同一批中也要逐项确认代数。冲突时不应消耗票号。'},
 history:{id:'history-012',title:'撤下作品后也要记住代数',detail:'五个键中有两个已经移除。整理并重开工作区，再读状态。',before:'只记得 3 个键',after:'保留 5 个键',why:'删除后仍需拦住迟到的旧编辑。漏记会让废片重新上架。'},
 delta:{id:'delta-005',title:'移除时刻跟着最后一次离开展区走',detail:'作品在第 2 版移出展区，之后又在别处发生编辑。',before:'移除记在第 3 版',after:'移除记在第 2 版',why:'外部更新若改写离开的标记，原展区清单也会被重新排序。'},
 page:{id:'page-006',title:'一批作品被分在两页',detail:'一批作品还没有交完，策展人已经开始下一次编辑。终端接着取 3 张。',before:'7、11、2 号',after:'4、5、6 号',why:'翻页要同时保留版本和批内位置。直接跳到下一版会漏掉同批余下的作品。'},
 bridge:{id:'bridge-004',title:'老终端接着取上午的清单',detail:'旧游标指定第 6 版结束，工作区又更新到了第 8 版。',before:'续到第 8 版',after:'只到第 6 版',why:'继续同一份交接时，新作品应留到下一次更新。'},
 terminal:{id:'terminal-025',title:'重启后再次收到最后一页',detail:'终端已经收齐。关机重开后，工作人员又带来最后一页。',before:'误报顺序错误',after:'确认，不重复应用',why:'重启后要知道上次接收的是哪一页，避免现场重复交付。'}
}
function excerpts(){
 const p=plan(1),out=JSON.parse(at(source,run).stdout)
 const proof=read(controls).rows.find(r=>r.id===source)
 const evidence=hash(request(source,run))
 assert.equal(evidence,proof.records[run+'.json.gz'])
 const checked=grade(out,p)
 const rows=Object.fromEntries(Object.entries(examples).map(([k,v])=>{
  const i=p.facts.findIndex(f=>f.id===v.id)
  assert.equal(checked[i].group,k)
  assert(checked[i].errors.length)
  const expected={ID:v.id,Error:p.facts[i].error,Data:p.facts[i].data}
  return [k,{step:p.input.Ops[i],actual:out[i],expected}]
 }))
 return {source,run,evidence,rows}
}
export function sample(full=false){
 const res=read(file)
 if(full)assert.deepEqual(res,excerpts())
 const control=read(controls).rows.find(r=>r.id===source)
 assert.equal(res.evidence,control.records[run+'.json.gz'])
 assert.deepEqual(Object.keys(res.rows),Object.keys(variants))
 const p=plan(1)
 for(const [k,x] of Object.entries(res.rows)){
  const i=p.facts.findIndex(f=>f.id===examples[k].id)
  assert.deepEqual(x.step,p.input.Ops[i])
  assert.deepEqual(x.expected,{ID:p.facts[i].id,Error:p.facts[i].error,Data:p.facts[i].data})
  assert.equal(x.actual.ID,x.expected.ID)
  assert.notDeepEqual(x.actual,x.expected)
  assert(control.score.main[0].issues.some(v=>v.id===x.actual.ID))
 }
 const {batch,history,delta,page,bridge,terminal}=res.rows
 const values=(s,get)=>[get(s.actual),get(s.expected)]
 assert.deepEqual(values(batch,r=>r.Error),['','stale'])
 assert.deepEqual(values(history,r=>r.Data.Keys),[3,5])
 assert.deepEqual(values(delta,r=>r.Data.Rows[0].At.Rev),[3,2])
 assert.deepEqual(values(page,r=>r.Data.Rows.map(k=>k.Card.Key)),[['art/7','art/11','art/2'],['art/4','art/5','art/6']])
 assert.deepEqual(values(bridge,r=>r.Data.End),[8,6])
 assert.deepEqual(values(terminal,r=>r.Error),['order',''])
 return res
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.argv[2]==='extract')locked(file,excerpts())
 console.log('Verified six original observations',sample(true).evidence)
}
