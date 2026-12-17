import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {tag,raw,root,anchors,read,txt,hash} from '../common.mjs'
import {verify,verifyScore,verifyQuality} from '../results.mjs'
import {inspect} from '../inspect.mjs'
import {secondary,incidents} from '../business/catalog.mjs'
import {build} from './generate.mjs'
import {embed} from './web.mjs'
import {csv} from './csv.mjs'
import {changes,groupResults,dec} from './data.mjs'
import {illustration,ratio} from './story.mjs'
const v=verify(),{d,docs,main,st}=build(v)
const byId=new Map(v.rows.map(x=>[x.job.id,x]))
const html=docs['index.html']
const payload=JSON.parse(html.split('id="payload">')[1].split('</script>')[0])
const middle=xs=>xs.filter(Number.isFinite).sort((a,b)=>a-b)[1]
const n=(rows,f)=>rows.filter(f).length
const usable=(s,k)=>s?.main.length===3&&s.main.every(x=>x.groups[k]&&!x.groups[k].bad&&!x.groups[k].missing)
test('对照无效时分数为空，零检出与缺失值分开显示',()=>{
 assert.equal(ratio(null,8),'—')
 assert.equal(ratio(0,0),'—')
 assert.equal(ratio(0,8),'0/8')
 assert.equal(ratio(7.5,8),'7.5/8')
 assert.equal(dec(144.45),'144.5')
 assert.equal(dec(1234.5,2),'1234.50')
 for(const s of [docs['README.md'],main.split('## v1.5.0')[0],html.split('class="page"').slice(1).join('').split('id="payload"')[0]]){
  assert(!/\b(null|undefined|NaN)\s*\/\s*\d/.test(s))
 }
})
test('每次开发只有一个位置，每档独立三份，追加和试跑分开',()=>{
 assert.equal(d.pilot.n,36)
 assert.equal(d.extra.n,d.allowed.length*45)
 assert.equal(d.total.n,byId.size)
 assert.equal(d.total.n,v.cfg.jobs.length+v.extra.rows.length)
 assert.equal(d.rows.length,d.total.n)
 assert.equal(new Set(d.rows.map(x=>x.id)).size,d.total.n)
 assert.deepEqual(d.rows.filter(r=>r.phase==='pilot').map(r=>r.id).sort(),v.cfg.jobs.map(r=>r.id).sort())
 for(const w of d.work){
  const extra=d.allowed.includes(w.task)
  assert.equal(w.total.n,extra?57:12)
  assert.equal(w.tiers.length,extra?19:4)
  assert.equal(w.gate.expand,extra)
  assert.equal(w.pilot.n,12)
  assert.deepEqual(w.tiers.filter(t=>t.phase==='pilot').map(t=>t.profile).sort(),[...anchors].sort())
  assert.equal(w.pairs.filter(p=>p.type==='version').length,extra?6:0)
 }
})
test('四档的合计只使用相同题量，按工具复核原始用量',()=>{
 assert.deepEqual(d.balanced.map(x=>x.profile),anchors)
 for(const t of d.balanced){
  const rows=v.pilot.rows.filter(r=>r.job.profile===t.profile)
  assert.equal(t.n,9)
  assert.equal(t.ready,n(rows,r=>r.score?.ready))
  assert.equal(t.near,rows.reduce((z,r)=>z+(r.score?.quality.adjacent??0),0))
  assert.equal(t.usage.seconds,rows.reduce((s,r)=>s+r.m.elapsedMS,0)/1000)
  if(t.valid===9){assert.equal(t.possible,72);assert.equal(t.adjacentMax,33)}
 }
 for(const [tool,a] of Object.entries(d.usage)){
  const rows=v.rows.filter(r=>r.job.tool===tool)
  assert.equal(a.n,rows.length)
  for(const k of ['input','output']){
   const values=rows.map(r=>r.m.usage?.[k+'_tokens'])
   assert.equal(a[k],values.every(Number.isFinite)?values.reduce((s,n)=>s+n,0):null)
  }
 }
})
test('直接从三轮、历史测试和竞态结果重算交付',()=>{
 for(const r of d.rows){
  const {score:s,m}=byId.get(r.id)
  const main=!!(m.submitted&&s?.built&&s.tested.pass&&s.main.length===3&&s.main.every(x=>x.pass))
  assert.equal(r.primary,main)
  assert.equal(r.ready,main&&!!s.race?.pass&&!s.race.race)
  assert.equal(r.complaint,!!usable(s,incidents[r.task]))
  assert.equal(r.guard,!!usable(s,'guard'))
  assert.equal(r.runs,Object.keys(byId.get(r.id).records).length-(s?1:0))
  assert.equal(r.reason===null,r.ready)
  assert.equal(r.seconds,m.elapsedMS/1000)
 }
})
test('受阻、业务偏差和缺证分别呈现，不混算成根因',()=>{
 const x={groups:{scope:{points:3,bad:2,missing:1}},issues:[{group:'scope',errors:['实际 blocked']},{group:'scope',errors:['计数不同']}]}
 const g=groupResults('migrate',[x,x,x]).find(v=>v.key==='scope')
 assert.equal(g.bad,3);assert.equal(g.blocked,3);assert.equal(g.missing,3);assert(!g.ok)
 assert(!groupResults('migrate',[])[0].ok)
})
test('每个回退只计一次，正常对照异常不进入有效分母',()=>{
 for(const t of d.tiers){
  const trio=t.ids.map(k=>byId.get(k))
  assert.deepEqual(trio.map(x=>x.job.n),[1,2,3])
  const valid=trio.filter(r=>r.score?.quality.valid)
  const rows=valid.flatMap(x=>x.score.quality.rows)
  assert.equal(t.valid,valid.length)
  assert.equal(t.possible,valid.length*8)
  assert.equal(t.checks,n(rows,x=>x.state==='caught'))
  assert.equal(t.near,n(rows,x=>x.state==='caught'&&secondary(t.task).includes(x.variant)))
  assert.equal(t.adjacentMax,valid.length*secondary(t.task).length)
  assert.equal(t.checks+t.status.review+t.status.untouched+t.status.missed,rows.length)
  assert.equal(t.med.seconds,middle(trio.map(x=>x.m.elapsedMS))/1000)
  if(t.valid===3)assert.equal(t.med.caught,middle(trio.map(x=>x.score.quality.detected)))
  assert.equal(t.ready,n(trio,x=>x.score?.ready))
 }
 for(const w of d.work)for(const x of w.variants){
  assert.equal(x.pilot.caught+x.pilot.missed+x.pilot.untouched+x.pilot.review,w.pilot.valid)
  assert.equal(x.total.caught+x.total.missed+x.total.untouched+x.total.review,w.total.valid)
 }
})
test('比较只用同工单同工具同系列，配对方向固定',()=>{
 assert.equal(st.pairs.length,6)
 assert.equal(st.ready.up+st.ready.same+st.ready.down,6)
 assert.deepEqual(st.totals.map(x=>[x.n,x.left,x.right,x.max]),[[3,27,33,33],[2,15,24,24]])
 for(const p of d.pairs){
  const get=k=>d.tiers.find(t=>t.task===p.task&&t.profile===k)
  const a=get(p.a),b=get(p.b)
  if(p.type==='effort'){assert.equal(a.name,b.name);assert.equal(a.effort,'low');assert.equal(b.effort,'high')}
  else{assert.equal(a.effort,b.effort);assert.match(a.name,/6\.2/);assert.match(b.name,/6\.3/)}
  assert.equal(p.ready,b.ready-a.ready)
  assert.equal(p.duration,b.med.seconds/a.med.seconds)
  if(p.complete)assert.equal(p.adjacent,b.med.adjacent-a.med.adjacent)
 }
})
test('扩量事实与原始试跑分离，交付或两项同向检出差才可入选',()=>{
 for(const w of d.work){
  const rs=v.pilot.rows.filter(r=>r.job.task===w.task)
  const bs=anchors.map(k=>rs.filter(r=>r.job.profile===k))
  const wins=a=>n(a,r=>r.score?.ready)
  const hit=(a,k,states)=>a.every(r=>states.includes(r.score?.quality.rows.find(v=>v.variant===k)?.state))
  const repeated=a=>{
   const freq=new Map()
   for(const {score:s} of a){
    if(s?.main.length!==3||s.main.some(x=>x.reason||!x.checks))continue
    const keys=s.main.map(x=>new Set(x.issues.filter(i=>i.errors.length&&!i.errors.some(e=>e.includes('实际 blocked')||e.includes('返回记录总数不符'))).map(i=>i.id)))
    for(const k of keys[0])if(keys.every(set=>set.has(k)))freq.set(k,1+(freq.get(k)??0))
   }
   return [...freq.values()].some(v=>v>=2)
  }
  const byDelivery=bs.some(b=>repeated(b)&&bs.some(a=>wins(a)-wins(b)>=2))
  const byTests=w.pilot.valid===12&&wins(rs)===12&&bs.some(a=>bs.some(b=>n(secondary(w.task),k=>hit(a,k,['caught'])&&hit(b,k,['untouched','missed']))>=2))
  const max=Math.max(...bs.flatMap(a=>bs.map(b=>n(secondary(w.task),k=>hit(a,k,['caught'])&&hit(b,k,['untouched','missed'])))))
  assert.equal(w.split.keys.length,max)
  const cli=rs.every(({job,m})=>m.completed&&m.code===0&&!m.timedOut&&!m.reroutes.length&&m.observed.every(x=>x===job.model))
  assert.equal(w.gate.expand,cli&&wins(rs)>0&&(byDelivery||byTests))
 }
})
test('每个展示的检出位置和代码增删行都能追到原文件',()=>{
 for(const r of d.rows){
  const files=payload.files[r.id]
  assert.deepEqual(files.map(f=>f.path),r.files)
  for(const f of files){
   const text=txt(root+'/submissions/'+r.id+'/files/'+f.path+'.txt')
   assert.equal(f.rows.filter(x=>x[1]>0).map(x=>x[2]).join('\n'),text.replace(/\n$/,''))
   assert.equal(f.add,n(f.rows,x=>!x[0]))
   assert.equal(f.del,n(f.rows,x=>!x[1]))
  }
  for(const v of r.variants.filter(v=>v.state==='caught')){
   const [file,no]=v.line.split(':')
   assert(files.find(x=>x.path===file&&x.test).rows.find(x=>x[1]===Number(no))[2].trim())
   assert(v.hits.every(x=>x>0))
  }
 }
 const sample=illustration(d)
 assert.equal(sample.pass.line,'handoff_test.go:118')
 assert.deepEqual(sample.pass.hits,[22,22,22])
 assert.deepEqual(sample.skip.hits,[9,9,9])
 const readLine=(r,p,n)=>txt(root+'/submissions/'+r.id+'/files/'+p+'.txt').split('\n')[n-1]
 assert.match(readLine(sample.x,'handoff_test.go',117),/Received: 2/)
 for(const [n,re] of [[61,/Request\(1,/],[70,/Received: i/],[130,/Limit: 3/],[134,/saved := dock.Inspect/],[149,/dock.Inspect\(\) != saved/]]){
  assert.match(readLine(sample.y,'shift_test.go',n),re)
 }
 assert.deepEqual(changes('a\nb\n','a\nc\n'),{add:1,del:1})
})
test('现场摘录对应校准，按行查询和错误输入均可核对',()=>{
 for(const w of d.work){
  const sample=inspect('example',w.task)
  assert.deepEqual(sample.expected,sample.reference)
  assert.notDeepEqual(sample.expected,sample.starter)
  const x=inspect(sample.ids[0],sample.key)
  assert(x.issue)
  if(existsSync(raw))assert.deepEqual(x.actual,sample.starter)
  else assert(x.notice)
  assert.throws(()=>inspect(sample.ids[0],sample.key,4))
  assert.throws(()=>inspect(sample.ids[0],'unknown-999'))
 }
 assert.throws(()=>inspect('../other'))
 assert.throws(()=>inspect('example','-'))
 assert.deepEqual(inspect('gates'),v.decision)
})
test('错误的检出、对照和交付数均被拒绝',()=>{
 const r=structuredClone(v.c.rows[0]),q=r.score.quality
 q.rows[0].hits[1]=0
 assert.throws(()=>verifyQuality(r.task,q))
 q.rows[0].hits[1]=1;q.control[2]='异常'
 assert.throws(()=>verifyQuality(r.task,q))
 const s=structuredClone(v.c.rows[0])
 s.score.ready=false
 assert.throws(()=>verifyScore(s,v.cfg))
})
test('换机复核关联到原提交，保留原有失效判定且不影响扩量',()=>{
 const review=d.review
 assert.equal(review.rows.length,12)
 assert.equal(review.before,11)
 assert.equal(review.perTier.length,4)
 assert.equal(review.perTier.reduce((n,x)=>n+x.rejected,0),review.negative)
 assert.equal(review.perTier.reduce((n,x)=>n+x.ok,0),review.positive)
 assert.equal(review.case.before,null)
 assert.equal(review.case.beforeValid,false)
 assert.equal(review.case.beforeReady,true)
 assert.equal(v.decision.gates.find(g=>g.task==='migrate').reason,'control')
 assert.equal(d.pilot.valid,35)
 assert.deepEqual(d.allowed,['restore'])
 assert.deepEqual(v.plan.originals.map(x=>x[0]).sort(),review.rows.map(x=>x.original).sort())
 const first=inspect('follow-original','encoding-003')
 const later=inspect('follow-corrected','encoding-003')
 assert.equal(first.issue.errors[0],'期望 cursor，实际 成功')
 assert.equal(later.issue,null)
 assert.deepEqual(first.step,later.step)
 assert.equal(first.expected.Error,'cursor')
 const snapshots=inspect('follow-neon-low-migrate-1','samples')
 assert.equal(snapshots.length,1)
 assert.equal(snapshots[0].expected.Error,'cursor')
 assert.equal(snapshots[0].actual.ID,'encoding-003')
 assert.equal(snapshots[0].repeat,true)
 assert.deepEqual(inspect('neon-low-migrate-1','samples'),[])
 for(const r of review.rows){
  assert.equal(r.id,'follow-'+r.original)
  assert.equal(r.before,byId.get(r.original).score.quality.detected)
  assert.equal(r.after,r.valid?n(r.rows,c=>c.state==='caught'):null)
  assert.equal(r.rounds.length,3)
 }
 assert.equal(d.audit.followup.caught,review.totals)
 assert.equal(d.audit.correctedChecks,8)
 assert.equal(d.totals.controls+d.totals.review+d.totals.recovery+d.total.runs,d.totals.containers)
})
test('中断恢复的全部 57 份复核，逐项核对触发数和来源',()=>{
 const r=d.recovery
 assert.equal(r.items.length,57)
 assert.equal(r.tiers.length,19)
 assert.equal(r.versions.length,6)
 assert.equal(r.versions.filter(v=>v.diff===0).length,4)
 assert.equal(r.versions.filter(v=>v.diff>0).length,2)
 assert(r.matched.includes('Medium 从 6 升至 8')&&r.matched.includes('High 从 7 升至 8'))
 assert.equal(r.prior,r.items.filter(x=>byId.get(x.original).score.quality.valid).length)
 assert.deepEqual(r.items.map(x=>x.original).sort(),d.rows.filter(x=>x.task==='restore').map(x=>x.id).sort())
 assert.equal(r.caught,d.audit.recovery.caught)
 assert.equal(d.audit.relayChecks,16)
 assert.equal(st.expanded.cases.length,2)
 assert.equal(st.expanded.ready.n,6)
 for(const x of r.items){
  const rec=v.relay.rows.find(y=>y.id===x.id)
  assert.equal(x.before,byId.get(x.original).score.quality.detected)
  assert.equal(x.after,rec.score.quality.detected)
  for(const a of x.rows)for(const [i,c] of x.channels[a.variant].entries()){
   if(!c.invalid)assert.equal(a.hits[i],c.direct+c.indirect)
  }
  if(x.cause==='input'&&x.valid)assert(x.childCounts.every(n=>n>=1))
  assert.equal(!x.beforeValid,!!x.explanation)
 }
 assert.equal(r.rescued,r.items.filter(x=>x.cause==='input'&&x.valid).length)
 assert.equal(r.sameVerdict,r.prior)
 assert.equal(r.stable,r.sameVerdict-1)
 assert.deepEqual(r.order.map(x=>x.selected.split('/').at(-1)),['erase','next'])
 const sample=r.items.find(x=>x.original===r.example.id)
 assert(sample.valid&&!sample.beforeValid)
 assert(sample.rows.some(x=>x.variant==='retain'&&x.state==='caught'))
 for(const obs of sample.channels.retain)assert.deepEqual(obs,{children:2,direct:4,indirect:1})
 if(existsSync(raw))for(const round of [1,2,3]){
  const log=inspect(sample.original,'control',round).stdout
  assert.equal(log.match(/shift_test\.go:123: EOF/g)?.length,2)
  assert.match(inspect(sample.id,'retain',round).stdout,/shift_test\.go:141: Display/)
 }
 assert.deepEqual(r.items.filter(x=>x.cause==='legacy').map(x=>x.original),['carbon-medium-restore-3'])
 for(const x of [...r.items,...d.review.rows]){
  for(const probe of x.rows.filter(q=>q.state==='caught')){
   const [file,line]=probe.line.split(':')
   assert(txt(root+'/submissions/'+x.original+'/files/'+file+'.txt').split('\n')[Number(line)-1].trim())
  }
 }
})
test('补充配对只用原四档，每题统一取复核或原判，未混入扩量样本',()=>{
 const all=[...v.supplement.rows,...v.relay.rows].filter(x=>x.original)
 const pairs=st.pairedReview.pairs
 assert.equal(pairs.length,6)
 for(const p of pairs){
  const parts=[p.a,p.b].map(profile=>v.pilot.rows.filter(x=>x.job.task===p.task&&x.job.profile===profile).map(x=>{
   const rec=p.task==='receipt'?x:all.find(a=>a.original===x.job.id)
   return rec.score.quality.adjacent
  }))
  assert(parts.every(items=>items.length===3))
  assert.equal(p.complete,parts.flat().every(Number.isFinite))
  assert.deepEqual([p.low,p.high],parts.map(xs=>p.complete?xs.reduce((s,m)=>s+m,0):null))
  assert.equal(p.possible,3*secondary(p.task).length)
 }
 assert.equal(st.pairedReview.series.length,2)
})
test('单文件报告包含同一份八表和提交，嵌入代码可安全当文本读取',()=>{
 assert.equal(Object.keys(payload.csv).length,8)
 assert.equal(payload.d.rows.length,d.total.n)
 for(const [k,data] of Object.entries(payload.csv))assert.equal(data,docs[k])
 assert.equal(payload.d.config,hash(root+'/inputs.json'))
 assert.equal(html.match(/<script/g).length,2)
 assert(!/<(?:script|img|link)[^>]+(?:src|href)=/i.test(html))
 assert(!/\b(?:fetch|XMLHttpRequest|WebSocket)\s*\(/.test(txt('workshop/report/ui.js')))
 const a='</script><mark>&<" >\u2028'
 assert(!embed(a).includes('<'))
 assert.equal(JSON.parse(embed(a)),a)
 assert.equal(csv(['a','b'],[['=x','a,b']]),"\ufeffa,b\r\n'=x,\"a,b\"\r\n")
 assert.throws(()=>csv(['a'],[['a','b']]))
 assert(main.startsWith('# 后端模型评测\n\n## '+tag))
 assert(main.endsWith(read('history/v1.5.0-sources.json.gz')['README.md'].split('\n').slice(2).join('\n')))
 assert(docs['README.md'].includes(d.config))
 assert(!docs['README.md'].includes('undefined'))
})
