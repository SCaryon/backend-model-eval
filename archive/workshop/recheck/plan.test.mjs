import test from 'node:test'
import assert from 'node:assert/strict'
import {root,read,hash,series,txt} from '../common.mjs'
import {plan} from '../business/plan.mjs'
import {clean,portable,fixture} from '../business/reference.mjs'
import {corrected,subject,followPlan,edge,cursor,origin} from './plan.mjs'
test('补充复核保留所有原始请求与预期，追加两代记录各两种合法与两种不合法输入',()=>{
 for(const [n,race] of [...series.map(x=>[x,false]),[1,true]]){
  const primary=plan(subject,n,race),extra=followPlan(n,race)
  assert.equal(extra.meta.checks-primary.meta.checks,10)
  const known=new Set(primary.facts.map(x=>x.id))
  assert.deepEqual(extra.facts.filter(x=>known.has(x.id)),primary.facts)
  assert.deepEqual(extra.input.Ops.filter(x=>known.has(x.ID)),primary.input.Ops)
  const items=extra.input.Ops.filter(x=>x.ID.startsWith('encoding-')&&x.Action==='pull')
  assert.equal(items.length,8)
  for(const [offset,fmt] of [[0,'p1.'],[3,'p2.']]){
   const a=items[offset].Query.Cursor
   const c=items[offset===0?6:7].Query.Cursor
   assert(a.startsWith(fmt)&&c.startsWith(fmt)&&a!==c)
   const parse=x=>JSON.parse(Buffer.from(x.slice(3),'base64url').toString('utf8'))
   assert.deepEqual(parse(c),parse(a))
   assert(!/[\r\n]/.test(a+c))
   for(const [i,char] of [[1,'\r'],[2,'\n']]){
    const q=items[offset+i]
    assert(edge.includes(q.ID))
    assert.equal(q.Query.Cursor.length,a.length+1)
    assert.equal(q.Query.Cursor.replace(char,''),a)
    assert.equal(extra.facts.find(x=>x.id===q.ID).error,'cursor')
   }
  }
 }
})
test('修正仅作用于参考副本的一处，不改变原题、候选测试或另八项行为开关',()=>{
 const pack=read(root+'/inputs.json')
 const original=read(root+'/pilot.json').rows.find(r=>r.job.id===origin)
 assert(original.score.ready&&!original.score.quality.valid)
 assert.deepEqual(original.score.quality.control,['断言失败','断言失败','断言失败'])
 const f='continuation_test.go'
 assert.equal(hash(root+'/submissions/'+origin+'/files/'+f+'.txt'),original.m.frozen[f])
 const probes=portable(subject,{[f]:txt(root+'/submissions/'+origin+'/files/'+f+'.txt')})
 for(const group of [clean(subject),portable(subject,fixture(subject)),probes]){
  const after=corrected(group)
  assert.deepEqual(Object.keys(after).filter(k=>after[k]!==group[k]),[cursor])
  assert(!group[cursor].includes('strings.ContainsAny(payload'))
  assert(after[cursor].includes('strings.ContainsAny(payload, "\\r\\n")'))
  assert.deepEqual(after[cursor].match(/mark\.Trigger\("\w+"\)/g),group[cursor].match(/mark\.Trigger\("\w+"\)/g))
 }
 assert.equal(hash('workshop/tasks/migrate/'+cursor),pack.tasks.migrate[cursor])
})
