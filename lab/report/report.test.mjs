import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {txt,base,root,read} from '../common.mjs'
import {inspect} from '../inspect.mjs'
import {verify,verifyScore} from '../results.mjs'
import {build} from './generate.mjs'
import {review} from './review.mjs'
import {csv,glossary} from './csv.mjs'
import {embed} from './web.mjs'
import {caseNames,follow} from './data.mjs'

const v=verify(),{d,docs,main}=build(v)
const payload=JSON.parse(docs['index.html'].match(/<script id="payload" type="application\/json">([\s\S]*?)<\/script>/)[1])
const numbers=keys=>keys.map(k=>d.total[k])

test('按开发次数比较两档，不把验收轮次当作独立提交',()=>{
 assert.deepEqual(numbers(['n','ready','primary','vet','alarms','observed','ordinary']),[12,12,12,12,0,6,40788])
 assert.deepEqual(d.profiles.map(r=>[r.n,r.seconds,r.tests,r.lines,r.observed]),[
  [3,130.11,226,26,0],[3,390.447,597,58,0],[3,161.293,373,25,3],[3,450.219,906,57,3]])
 assert.deepEqual(d.pairs.map(r=>[r.diff,r.testDiff,r.seconds.toFixed(2),r.output.toFixed(2)]),[[0,0,'3.00','3.38'],[0,0,'2.79','3.54']])
 assert.equal(d.signal,'ceiling')
 assert(d.rows.every(r=>r.rounds.length===3&&r.rounds.every(t=>t.points===823&&t.n===1133)))
 assert.equal(d.x.total,24)
 assert.deepEqual(d.x.tasks.map(r=>[r.ready,r.nobs]),[[12,5016],[12,9036]])
 assert(d.ctrl.every(r=>r.proper===r.ready))
 assert.equal(d.ctrl.reduce((s,c)=>s+c.runs,0),179)
})
test('三组记录分别追溯，纠错保留首次对照异常',()=>{
 assert.deepEqual(numbers(['initial','firstCount','valid','caught','all','judged','classic','modern','clean']),[11,66,12,72,12,72,6,3,3])
 assert.equal(d.total.neighborN,144)
 for(const r of d.rows){
  assert.deepEqual(r.initial.rows.map(x=>x.variant),caseNames)
  assert.deepEqual(r.diagnoses.map(x=>x.variant),caseNames)
  assert.deepEqual(r.near.map(x=>x.variant),follow)
  assert.equal(r.clean,r.cursors.every(v=>v.ok))
  assert.equal(r.ready,true)
  assert.equal(r.initial.valid,r.id!=='astra63-low-desk-2')
  assert(r.initial.rows.every(x=>x.state===(r.initial.valid?'caught':'control')))
  assert(r.diagnoses.every(x=>x.state==='caught'))
  assert.equal(r.runs,26)
  assert.equal(r.followup.runs,61)
 }
 assert.equal(d.totals.files,d.totals.builds+d.totals.containers)
 assert.deepEqual(d.profiles.map(p=>p.near),[33,36,11,21])
 assert.deepEqual(d.nearby.map(g=>g.caught),[6,12,6,6,9,12,9,10,12,10,5,4])
 assert.equal(d.nearby.filter(g=>g.missed||g.review).length,1)
 assert.equal(d.nearCounts.untouched,41)
})
test('收到错误的控制结果或触发数时阻止归为检出',()=>{
 const r=v.add.rows[0]
 const e=structuredClone(r.score)
 e.quality.control[1]='断言失败'
 assert.throws(()=>verifyScore(e,r.runs,true))
 const f=structuredClone(r.score)
 f.quality.rows.find(t=>t.state==='caught').hits[0]=0
 assert.throws(()=>verifyScore(f,r.runs,true))
 const stale=structuredClone(d)
 stale.profiles[0].near++
 assert.throws(()=>review(stale))
})
test('离线 HTML 内的 85 份文件视图均可还原提交和初始文件',()=>{
 let n=0
 const split=s=>s?s.replace(/\n$/,'').split('\n'):[]
 for(const r of d.rows){
  const files=payload.files[r.id]
  assert.deepEqual(files.map(f=>f.path),r.files.map(f=>f.path))
  for(const f of files){
   n++
   const a=base('desk')+'/'+f.path,b=root+'/submissions/'+r.id+'/files/'+f.path+'.txt'
   for(const [i,s] of [[0,fs.existsSync(a)?txt(a):''],[1,txt(b)]]){
    const lines=f.rows.filter(c=>c[i])
    assert(lines.every((l,j)=>l[i]===j+1))
    assert.deepEqual(lines.map(l=>l[2]),split(s))
   }
   assert.equal(f.add,f.rows.filter(l=>!l[0]).length)
   assert.equal(f.del,f.rows.filter(l=>!l[1]).length)
  }
 }
 assert.equal(n,85)
})
test('静态网页与九份 CSV 的内容一致，所有原始标号可追溯',()=>{
 const counts={comparison:4,attempts:12,effort:2,checks:108,regressions:72,extension:24,controls:23,cursors:24,neighbors:144}
 assert.deepEqual(Object.keys(counts).sort(),Object.keys(glossary).sort())
 for(const [k,n] of Object.entries(counts)){
  const name=k+'.csv'
  assert.equal(payload.csv[name],docs[name])
  assert.equal(docs[name].trimEnd().split('\r\n').length,n+1)
  assert(docs['README.md'].includes(']('+name+')'))
 }
 assert.deepEqual(payload.d,JSON.parse(JSON.stringify(d)))
 assert.equal((docs['index.html'].match(/<script\b/g)||[]).length,2)
 assert.doesNotMatch(docs['index.html'],/<(?:script|img)\b[^>]+\bsrc\s*=/i)
 for(const {id} of d.rows)assert(docs['README.md'].includes('<a id="'+id+'"></a>'))
 const old=read('history/v1.4.0-sources.json.gz')['README.md']
 assert(main.endsWith(old.slice(old.indexOf('## v1.4.0'))))
})
test('CSV 处理换行、引号和公式前缀，网页转义后源码可无损读取',()=>{
 const sample='</script><&>\u2028\u2029\n中文'
 assert.doesNotMatch(embed(sample),/[<>&\u2028\u2029]/)
 assert.equal(JSON.parse(embed(sample)),sample)
 const out=csv(['a','b','c','d'],[[' =IF(1,2,3)','a"\nb',-27,'@name']])
 assert.equal(out,'\ufeffa,b,c,d\r\n"\' =IF(1,2,3)","a""\nb",-27,\'@name\r\n')
 assert.throws(()=>csv(['a','a'],[]))
 assert.throws(()=>csv(['a'],[[1,2]]))
})
test('检查点查询只读，能区分追加输入和主验收',()=>{
 const row=inspect('example','page')
 assert.equal(row.id,'page-006')
 assert.notDeepEqual(row.actual.Data.Rows,row.expected.Data.Rows)
 assert.equal(inspect('astra63-low-desk-1','page-006').issue,null)
 const result=inspect('y-astra63-low-desk-1','modern-004')
 assert.equal(result.expected.error,'cursor')
 assert.equal(result.issue.id,'modern-004')
 assert.equal(inspect('y-astra63-low-desk-2','modern-004').issue,null)
 assert.throws(()=>inspect('astra63-low-desk-1','modern-004'))
 assert.throws(()=>inspect('x-neon-low-folio-1','../pilot'))
 assert.throws(()=>inspect('y-astra63-low-desk-1','preview',4))
})
