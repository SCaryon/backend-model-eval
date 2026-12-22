import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import {existsSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {dataset} from './data.mjs'
import {build,evidence} from './generate.mjs'
import {read,report,root} from '../common.mjs'
import {trialFile} from '../pilot/evaluate.mjs'
import {catalog,history} from '../regular.mjs'
import {csv} from './tables.mjs'

test('常规题只取两道，原题历史重算独立列示',()=>{
 const plans=catalog()
 assert.deepEqual(plans.map(p=>[p.code,p.jobs.length,p.variants.length]),[['R-407',12,4],['B-552',12,4]])
 assert.deepEqual(history().map(t=>[t.total,t.valid,t.perfect,t.caught]),[[57,56,40,[56,45,53,47]],[12,12,6,[12,6,12,12]]])
})
test('CSV 保留引号、逗号与数字差值，规避公式解释',()=>{
 assert.equal(csv(['甲','乙','丙'],[['a,"b"','=c',-1]]),'\ufeff"甲","乙","丙"\r\n"a,""b""","\'=c","-1"\r\n')
})

const ready=existsSync(trialFile)
const data=ready?dataset():null,docs=ready?build(data):null
test('交付分母只计独立提交，测试检出仅看通过正常对照的测试',{skip:!ready},()=>{
 const {rows,total,profiles,pairs}=data
 assert.equal(total.n,12)
 assert.equal(total.runs,rows.reduce((n,r)=>n+r.runs,0))
 assert.equal(total.max,total.valid*4)
 assert.equal(total.hits,data.probes.reduce((s,p)=>s+p.caught,0))
 assert.equal(data.review.pattern,12)
 assert.equal(data.review.shared,10)
 assert(rows.every(r=>r.packages.join('/')==='book/bundle/library'))
 assert.equal(new Set(rows.map(r=>r.id)).size,12)
 assert.equal(new Set(rows.map(r=>r.proof)).size,12)
 for(const p of profiles){
  assert.equal(p.n,3)
  assert.equal(p.dev,p.trials.map(x=>x.seconds).sort((a,b)=>a-b)[1])
 }
 for(const p of pairs)assert.equal(p.difference,profiles.find(x=>x.id===p.to).delivered-profiles.find(x=>x.id===p.from).delivered)
 const evidenceN=[root+'/controls.json',trialFile].map(f=>read(f)).reduce((sum,r)=>sum+r.boxes+r.rows.filter(x=>x.score).length,0)
 assert.equal(evidence().trim().split('\n').length,evidenceN)
})
test('报告链接、汇总表和离线切换可复算',{skip:!ready},()=>{
 const html=docs['index.html'],text=docs['README.md']
 assert.equal(docs['trials.csv'].trim().split('\r\n').length,13)
 assert.equal(docs['tests.csv'].trim().split('\r\n').length,1+data.rows.reduce((n,r)=>n+r.probes.length,0))
 assert.equal((html.match(/<details /g)||[]).length,12)
 assert(!html.includes('undefined')&&!text.includes('undefined'))
 assert(!/<(?:link|script|img)\b[^>]+(?:src|href)=/i.test(html))
 new vm.Script(html.match(/<script>([\s\S]+)<\/script>/)[1])
 for(const [,file] of text.matchAll(/\]\(([^)]+)\)/g)){
  if(Object.hasOwn(docs,file))continue
  assert(existsSync(resolve(dirname(report+'/README.md'),file)),file)
 }
})
