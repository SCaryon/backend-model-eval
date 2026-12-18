import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {resolve} from 'node:path'
import vm from 'node:vm'
import {root,report,read,hash,series} from '../common.mjs'
import {trialFile} from '../pilot/evaluate.mjs'
import {configFile} from '../pilot/plan.mjs'
import {dataset,median,loadSummary} from './data.mjs'
import {build,evidence} from './generate.mjs'
import {csv} from './tables.mjs'
const ready=existsSync(trialFile)
const d=ready?dataset():null,docs=ready?build(d):null

test('报告中的观察与两题逐份记录一致，不影响已冻结的判定',{skip:!ready},()=>{
 const [s,p]=d.sections
 assert.equal(s.total.delivered,12)
 assert.equal(p.total.delivered,12)
 assert.equal(s.total.hits,48)
 assert.equal(p.total.hits,29)
 assert.deepEqual(p.groups.map(g=>g.hits),[7,9,3,10])
 assert.deepEqual(p.groups.map(g=>g.typical.speed),[7266,8626,9531,8843])
 assert.deepEqual(p.probes.map(x=>x.caught),[7,11,9,2])
 const observations=d.rows.flatMap(x=>x.loads)
 assert.equal(observations.length,60)
 assert.equal(observations.filter(x=>x.pass).length,57)
 assert(observations.every(x=>!x.error))
 assert.equal(observations.filter(x=>x.reasons.includes('P99 超限')).length,3)
 assert.equal(observations.filter(x=>x.reasons.includes('吞吐不足')).length,2)
 const high=d.rows.find(x=>x.job==='astra62-high-perf-1')
 assert.equal(Math.min(...high.loads.map(x=>x.p99us)),1276)
 assert.equal(Math.max(...high.loads.map(x=>x.p99us)),252729)
 assert.deepEqual(high.probes[0].hits,[0,1,2])
 assert.deepEqual(d.rows.find(x=>x.job==='astra62-medium-perf-2').probes[0].hits,[1,1,0])
 for(const r of d.rows.filter(x=>x.task==='stream')){
  assert.deepEqual(r.changed.filter(x=>!x.endsWith('_test.go')),['internal/feed/cursor.go','internal/stream/tape.go'])
 }
})

test('中位数剔除无法测量的轮次，不把内存耗尽算成零延迟',()=>{
 assert.equal(median([2,3,7,4]),3.5)
 assert.equal(median([null,undefined]),null)
 const x=loadSummary([{error:'容器内存耗尽'},{error:'运行超时'},{pass:true,rssKiB:65536,p99us:132000,pagesSec:3500,writeUs:271000}])
 assert.equal(x.oom,1)
 assert.equal(x.measured,1)
 assert.equal(x.p99,132)
 assert.equal(x.rss,64)
 assert.equal(x.timeout,1)
})
test('CSV 表头与数据对齐，保留负数，防止把文本误识别为公式',()=>{
 assert.throws(()=>csv(['甲'],[['a',1]]))
 assert.equal(csv(['甲','乙','丙'],[['a,"b"','=c',-1]]),'\ufeff"甲","乙","丙"\r\n"a,""b""","\'=c","-1"\r\n')
})
test('公开负载和冻结要求一致，双基线逐轮齐全',()=>{
 const cfg=read(configFile),controls=read(root+'/controls.json')
 assert.equal(cfg.version,'1.8.0')
 assert.equal(controls.rows.length,16)
 assert.equal(controls.boxes,115)
 assert.equal(hash(root+'/controls.json'),cfg.programs[root+'/controls.json'])
 for(const row of controls.rows.filter(r=>r.score.load)){
  assert.equal(row.score.load.wins,row.id==='ref-perf-starter'?0:5)
  assert.deepEqual(row.score.load.rounds.map(x=>x.seed),cfg.load.seeds)
  if(row.score.ready)assert.deepEqual(row.score.load.rounds.map(x=>x.oracle),cfg.load.digests)
 }
})
test('分题汇总以独立提交为分母，跨档差与用时可重建',{skip:!ready},()=>{
 assert.equal(d.rows.length,24)
 assert.equal(new Set(d.rows.map(x=>x.id)).size,24)
 assert.equal(new Set(d.rows.map(x=>x.proof)).size,24)
 for(const s of d.sections){
  assert.equal(s.total.n,12)
  assert.equal(s.total.possible,s.total.valid*4)
  assert.equal(s.total.hits,s.probes.reduce((n,r)=>n+r.caught,0))
  for(const g of s.groups){
   assert.deepEqual(g.trials.map(t=>t.n),series)
   assert.equal(g.dev,g.trials.map(r=>r.seconds).sort((a,b)=>a-b)[1])
   assert.equal(g.delivered,g.trials.filter(r=>r.ready).length)
  }
  for(const p of s.pairs){
   const a=s.groups.find(g=>g.id===p.from),b=s.groups.find(g=>g.id===p.to)
   assert.equal(p.delivery,b.delivered-a.delivered)
   assert.equal(p.hits,a.valid===3&&b.valid===3?b.hits-a.hits:null)
  }
 }
 const files=[root+'/controls.json',trialFile].map(read).reduce((n,r)=>n+r.boxes+r.rows.filter(x=>x.score).length,0)
 assert.equal(evidence().trim().split('\n').length,files)
})
test('逐轮明细核对，所有可测路线对应冻结预期且达标规则可复算',{skip:!ready},()=>{
 const {load}=read(configFile),t=load.target
 for(const r of d.rows){
  if(r.task==='stream'){assert.equal(r.loads.length,0);assert.equal(r.ready,r.functional);continue}
  if(!r.loads.length){assert(!r.ready);continue}
  assert.deepEqual(r.loads.map(x=>x.seed),load.seeds)
  for(const [i,x] of r.loads.entries()){
   if(x.error){assert(!x.pass);continue}
   assert.equal(x.oracle,load.digests[i])
   assert.equal(x.pass,x.rssKiB<=t.rssKiB&&x.p99us<=t.p99us&&x.pagesSec>=t.pagesSec)
  }
  const good=r.loads.filter(x=>x.pass).length
  const wrong=r.loads.some(x=>x.error&&!['容器内存耗尽','运行超时'].includes(x.error))
  assert.equal(r.ready,r.functional&&good>=4&&!wrong)
 }
})
test('报告及离线交互页未遗漏失败与缺测记录',{skip:!ready},()=>{
 const html=docs['index.html'],text=docs['README.md']
 for(const [k,lines] of Object.entries({metrics:4,trials:24,pairs:4,baselines:15,load:d.total.load.rounds,summary:8,tests:d.rows.flatMap(r=>r.probes).length})){
  assert.equal(docs[k+'.csv'].trim().split('\r\n').length,lines+1)
 }
 assert.equal((html.match(/<details /g)||[]).length,24)
 assert(!html.includes('undefined')&&!text.includes('undefined'))
 assert(!/<(?:link|script|img)\b[^>]+(?:src|href)=/i.test(html))
 new vm.Script(html.match(/<script>([\s\S]+)<\/script>/)[1])
 for(const [,file] of text.matchAll(/\]\(([^)]+)\)/g)){
  if(Object.hasOwn(docs,file))continue
  assert(existsSync(resolve(report,file.split('#')[0])),file)
 }
})
