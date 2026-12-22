import fs from 'node:fs'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {tasks} from '../lib.mjs'
import {dataDir} from '../plan.mjs'
import {dec,median} from './data.mjs'

export const delta=x=>x==null?'—':x>0?'+'+x:String(x)
export const fold=x=>x==null?'—':dec(x,2)+'×'
export const objects={
 folio:{code:'F-4821',title:'老书签为什么又能看到撤回的作品？',work:'合辑换了发布设置。旧链接有时还能翻出撤回的作品，页首总数也对不上。',constraint:'要兼容两种旧链接、分页、缓存与导出。每个读请求最多取三次历史正文。',probe:'把作品撤回再发布，比较新旧链接。旧链接应保留原先的标题与顺序，同时排除期间失去过可见性的作品。'},
 stream:{code:'S-730',title:'订阅换了，进度为何不再更新？',work:'旧会话一直显示正在停止。同名新订阅收到几条消息后也不再更新，退出后仍有后台活动。',constraint:'同时保护在途取消、排队票据、新旧路由和退出等待。以明确的业务信号控制先后顺序。',probe:'让旧回调暂时不返回，先停用再注册同名订阅。检查排队票据和新路由，再放行旧回调，确认新订阅仍收得到消息。'}
}
export function stepSummary(d){
 const stats=a=>({n:a.length,more:a.filter(r=>r.primary>0).length,less:a.filter(r=>r.primary<0).length,
  equal:a.filter(r=>r.primary===0).length,slower:a.filter(r=>r.time>1).length,token:a.filter(r=>r.output>1).length,
  moreTests:a.filter(r=>r.tests>0).length,better:a.filter(r=>r.quality>0).length,measured:a.filter(r=>r.quality!==null).length,
  same:a.filter(r=>r.quality===0).length,range:[Math.min(...a.map(r=>r.time)),Math.max(...a.map(r=>r.time))]})
 const anchors=stats(d.direct),adjacent=d.pairs.length?stats(d.pairs):null
 return {anchors,adjacent}
}
export function comparison(d){
 const {anchors:p,adjacent:q}=stepSummary(d)
 const first=p.equal===p.n?'四组同题对照的主交付通过数都没变。':'四组同题对照中，High 主交付通过数更多的有 '+p.more+' 组，持平 '+p.equal+' 组，更少 '+p.less+' 组。'
 const out=d.direct.map(x=>x.output).filter(Number.isFinite)
 const lines=[first+'High 的开发中位用时为 Low 的 '+dec(p.range[0],2)+' 至 '+dec(p.range[1],2)+' 倍'+
  (out.length===4?'，输出量中位数为 '+dec(Math.min(...out),2)+' 至 '+dec(Math.max(...out),2)+' 倍。':'。')]
 if(p.moreTests===4&&p.measured===4){
  const tests=d.direct.map(r=>r.tests)
  lines.push('升档后，新增测试的中位行数多了 '+Math.min(...tests)+' 至 '+Math.max(...tests)+' 行。能稳定检出全部四种回归的提交数，'+p.better+' 组增加、'+p.same+' 组持平、'+(p.measured-p.better-p.same)+' 组减少。')
 }
 if(q)lines.push('对扩量工单的 '+q.n+' 组相邻档位单独比较，升档后主交付通过数增加 '+q.more+' 组、持平 '+q.equal+' 组、减少 '+q.less+' 组。开发中位用时增加 '+q.slower+' 组。'+q.measured+' 组有完整的测试对照，四项检出份数增加 '+q.better+' 组。')
 lines.push('每组比较同一系列、同一工单下的两档，每档三次。差值以高档减低档计算，用量比只看同一工具回传的输出量，不折算为费用。')
 return lines
}
export function contrast(d,task){
 const set=d.rows.filter(r=>r.task===task&&r.valid)
 const stable=set.filter(r=>r.allFour),other=set.filter(r=>!r.allFour)
 const med=list=>median(list.map(r=>r.testLines))
 const a=med(stable),b=med(other)
 const sizes=set.map(r=>r.testLines)
 const range=sizes.length?'最短 '+Math.min(...sizes)+' 行，最长 '+Math.max(...sizes)+' 行。':''
 const line=a!=null&&b!=null?'四项均检出的 '+stable.length+' 份新增测试中位 '+a+' 行，其他 '+other.length+' 份有效提交的中位数为 '+b+' 行。':
  !sizes.length?'本题没有可比较的移植样本。':!other.length?'全部 '+stable.length+' 份有效测试都检出了四种回退。'+range:
  '本题没有提交检出四种回退。有效测试中，'+range
 return {a,b,z:stable.length,y:other.length,both:stable.filter(r=>r.ready).length,
  readyOther:other.filter(r=>r.ready).length,line}
}
// Two illustrative pairs from the fixed pilot. These never enter the gate or score.
const examples={
 folio:{variant:'export',base:'astra63-low-folio-',state:'untouched',location:'continuity_test.go:69',snippet:'db.Open().Export',
  note:'第 1 份翻过一件仍可见的作品，剩一件，总数应为两件。第 2 份也调用了导出，但先前翻过的作品已被撤回，剩余数和总数都是三件，错误副本没有触发。'},
 stream:{variant:'cancel',base:'neon-high-stream-',state:'review',location:'lifecycle_test.go:117',snippet:'active handler cancel',
  note:'第 2 份测试确实报告了等待取消超时，但三轮都触及整套测试的 15 秒上限，没留下完整的变更触发计数。按预设规则列为待复核，无法认定为漏检。'}
}
export function stories(d){
 const result={}
 for(const task of tasks){
  const spec=examples[task]
  const part=d.byTask[task].detail.find(v=>v.key===spec.variant)
  const samples=[1,2].map(n=>{
   const r=d.rows.find(r=>r.id===spec.base+n)
   assert(r.task===task&&r.valid&&r.primary&&r.ready&&r.phase==='pilot')
   const v=r.variants.find(v=>v.variant===part.key)
   assert.equal(v.state,n===1?'caught':spec.state)
   const example={id:r.id,name:r.label+' · 第 '+r.n+' 次',state:v.state,hits:v.hits,
    label:d.definitions[v.state],test:v.test??null,line:v.line??null,results:v.results,primary:r.primary,lines:r.testLines}
   if(v.line){
    const [filename,n]=v.line.split(':')
    const code=fs.readFileSync(join(dataDir(r.id),'files',filename+'.txt'),'utf8').split('\n')[Number(n)-1].trim()
    assert(code)
    example.assertion=code
   }else{
    const [file,k]=spec.location.split(':')
    assert(fs.readFileSync(join(dataDir(r.id),'files',file+'.txt'),'utf8').split('\n')[Number(k)-1].includes(spec.snippet))
    if(task==='folio')assert.deepEqual(v.hits,[0,0,0])
    if(task==='stream')assert.deepEqual(v.results,['超时','超时','超时'])
   }
   return example
  })
  result[task]={task,key:part.key,name:part.name,samples,note:spec.note,location:spec.location}
 }
 return result
}

export function observation(d,task){
 const p=d.byTask[task],s=p.total
 const a=d.rows.filter(r=>r.task===task).flatMap(r=>r.rounds)
 const n=a.reduce((sum,x)=>sum+x.n,0)
 const amount=String(n).replace(/\B(?=(\d{3})+(?!\d))/g,',')
 const unit=task==='folio'?' 次读取响应':' 个订阅状态检查点'
 return s.ready===s.n?
  '共完成 '+a.length+' 轮普通验收，核对 '+amount+unit+'。所有提交都通过了三轮业务验收和一次独立竞态检查。'+
  p.allRobust+' 个档位还做到了三份测试都检出四种回归。':
  '普通验收核对 '+amount+unit+'。有 '+s.recurring+' 份提交在三轮出现同一问题，'+s.mixed+' 份只通过部分轮次。竞态版记录 '+s.races+' 份数据竞争报告。'
}
