import assert from 'node:assert/strict'
import {txt,root} from '../common.mjs'
import {sourceLink} from './data.mjs'

const pathLine=(id,file,line,pattern)=>{
 const source=txt(root+'/submissions/'+id+'/files/'+file+'.txt')
 assert.match(source.split('\n')[line-1],pattern)
 return sourceLink(id,file,line)
}
export function review(d){
 const t=d.total
 assert.deepEqual([d.x.ready,t.ready,t.initial,t.firstCount,t.caught,t.near,t.neighborN],[24,12,11,66,72,101,144])
 assert.deepEqual(d.profiles.map(g=>[g.ready,g.classic,g.modern,g.clean,g.near]),[[3,1,1,1,33],[3,2,2,2,36],[3,0,0,0,11],[3,3,0,0,21]])
 assert.deepEqual(d.nearCounts,{caught:101,missed:1,untouched:41,review:1,control:0,unavailable:0})
 assert.deepEqual(d.rows.filter(r=>!r.initial.valid).map(r=>r.id),['astra63-low-desk-2'])
 const common=d.project.paths.filter(p=>d.rows.every(r=>r.files.some(f=>f.path===p.path)))
 assert.equal(common.length,5)
 const changed=d.rows.filter(r=>r.files.some(f=>f.path==='internal/feed/cursor.go'))
 assert.equal(changed.length,6)
 assert.deepEqual(changed.map(r=>r.id),d.rows.filter(r=>r.cursors[0].ok).map(r=>r.id))
 const p=d.rows.find(r=>r.id==='astra63-low-desk-2').near.find(v=>v.variant==='preview')
 const q=d.rows.find(r=>r.id==='neon-high-desk-3').near.find(v=>v.variant==='preview')
 assert.deepEqual([p.state,p.hits,q.state,q.hits],['missed',[2,2,2],'review',[10,0,10]])
 const low='astra63-low-desk-2',file='handoff_test.go'
 const refs={
  invalid:pathLine(low,file,210,/t\.Error\(cursor, e\)/),
  missed:pathLine(low,file,169,/dock\.Display\(\)\.Rev/),
  later:pathLine(low,file,188,/reflect.DeepEqual/),
  review:pathLine('neon-high-desk-3','handoff_regression_test.go',865,/_ = dock.Display/),
  caught:pathLine('astra63-high-desk-2','market_viewer_test.go',68,/marketSheet/),
  discard:pathLine('astra63-high-desk-2','market_viewer_test.go',185,/marketProgress/),
  after:pathLine('neon-high-desk-3','handoff_regression_test.go',733,/Discard/)
 }
 const short='真正拉开差距的是测试能发现多少相邻故障。每档另有 36 项事后诊断，Astra 从 Low 的 33 项升到 High 的 36 项，Neon 从 11 项升到 21 项。两组升档都增加了测试行数和开发用时。'
 const correction='参考实现漏判了两类损坏的续页记录。Astra Low 第 2 份测试指出了问题。首轮 66 项检出、6 项无法判定。修正参考并重测全部提交后，原六种回退合计 72/72。主交付成绩保留。'
 const cursor='旧格式的相册栏是 null 时，6 份正确拒绝。新格式缺少 Base 时，3 份正确拒绝。两项都过的有 3 份。每种问题记录前后都夹有合法记录，所有实现均能继续读取合法记录。'
 const caution='追加检查是在看到原结果后确定的，不能追记为盲测分数，也不能用一张工单推断整体能力。'
 const scope='12 份提交都改了手写对照涉及的 5 个文件，另有 6 份修改了游标解析。现场记录逐一提到了六类症状。项目总行数增加后，故障位置仍然集中。'
 const next='下一轮可用同一项目设计多张相互独立的工单。把相邻场景和正常格式对照在开发前固定，保留完整产品约定，现场记录只给一条实际业务链路。'
 const details=[
  'Astra Low 第 2 份的[现场断言]('+refs.invalid+')要求拒绝旧端的空值和缺少起点的新端记录。参考实现把它们分别解读为空串和零。旧端约定为字符串数组，新端要求显式给出起点。两处错误均已在独立副本修正，未修改候选代码。',
  '在“尚未收齐就提前更新展板”这一项，Astra Low 第 2 份[只核对临时阶段的显示版本]('+refs.missed+')，到[交接结束]('+refs.later+')才核对完整内容。三轮各触发两次都通过。Astra High 第 2 份在[收齐前就对照了旧展板]('+refs.caught+')，三次检出。',
  'Neon High 第 3 份的[并发读取]('+refs.review+')没有使用返回的显示内容。这一分支三轮分别触发 10、0、10 次，三轮测试都通过。依照规则列为待复核。',
  '只有 4 份测试能发现“放弃暂存误清空旧展板”。Astra High 第 2 份在[已经收到一部分新作品时取消]('+refs.discard+')。Neon High 第 3 份在[上一笔交接已结束]('+refs.after+')时调用取消，覆盖的是另一个状态。'
 ]
 return {short,correction,cursor,caution,scope,next,details,refs}
}
