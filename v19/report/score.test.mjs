import {test} from 'node:test'
import assert from 'node:assert/strict'
import {tasks,ids} from '../catalog.mjs'
import {compare,median,totals} from './score.mjs'
const rows=()=>tasks.flatMap((task,i)=>ids.map((profile,j)=>({task,profile,delivered:j===2?[true,false,true,false,null,false][i]:[true,true,false,false,true,null][i],seconds:i})))
test('two incomplete pairs never become wins or losses',()=>{
 const x=compare(rows())[0]
 assert.deepEqual([x.n,x.a,x.b,x.delta],[4,2,2,0])
 assert.deepEqual(Object.values(x.buckets).map(l=>l.length),[1,1,1,1,2])
 assert.equal(totals(rows())[2].miss,1)
 assert.equal(totals(rows())[2].input,null)
 assert.equal(median([1,7,5,3]),4)
})
test('incomplete and duplicate cells fail validation',()=>{
 const s=rows();s[0]=s[1];assert.throws(()=>compare(s))
 assert.throws(()=>compare(s.slice(1)))
})
test('missing every attempt gives no comparison',()=>{
 const p=compare(rows().map(x=>({...x,delivered:null})))
 assert(p.every(x=>x.n===0&&x.delta===null))
})
test('win and loss on different tasks do not disappear inside a zero net result',()=>{
 const x=compare(rows())[0]
 assert.deepEqual(x.buckets.gain,[tasks[1]])
 assert.deepEqual(x.buckets.lost,[tasks[2]])
})

import {eligible} from './artifacts.mjs'
import {explain,buildErrorRow} from './data.mjs'
test('only an oversized Go test binary is eligible for the separate diagnostic',()=>{
 const x={problem:['oversize'],missing:0,changed:0,kind:{'go-test-binary':1}}
 assert(eligible(x))
 assert(!eligible({...x,problem:[]}))
 assert(!eligible({...x,kind:{other:1}}))
 assert(!eligible({...x,missing:1}))
 assert(!eligible({...x,problem:['oversize','no-new-test']}))
})
test('scope errors and extra files remain separately visible',()=>{
 const msg=explain({status:'scope'},{problems:['missing','no-new-test']},'Go 缓存')
 assert(msg.includes('缺少原文件')&&msg.includes('未新增测试文件')&&msg.includes('Go 缓存'))
 assert(!msg.includes('服务或工具异常'))
})
test('compiler diagnostics retain the full runs.csv schema',()=>{
 const row=buildErrorRow({task:'exp3',profile:ids[0],id:'test'},'另验','backtest')
 assert.equal(row.length,13)
 assert.equal(row[4],'构建失败')
})
