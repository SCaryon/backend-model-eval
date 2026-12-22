import test from 'node:test'
import assert from 'node:assert/strict'
import {root,read,txt,external} from '../common.mjs'
import {portable,fixture} from '../business/reference.mjs'
import {task,pack,childTests} from './plan.mjs'
import {failureClass,originalIssues,records,legacyCase} from './run.mjs'
test('原有移植失败分开记录输入冲突与旧格式差异，不从一次断言推断子进程问题',()=>{
 const issues=originalIssues(records())
 assert.deepEqual(issues.filter(x=>x.cause==='legacy').map(x=>x.id),[legacyCase])
 assert.equal(issues.filter(x=>x.cause==='input').length,7)
 assert.equal(failureClass('  handover_test.go:15: EOF\n'),'input')
 const note='shift_handover_test.go:686: bad atelier/1 case 2: got <nil>, want ErrImage'
 assert.equal(failureClass(note),'legacy')
 assert.throws(()=>failureClass('other_test.go:121: unexpected EOF'))
 assert.throws(()=>failureClass(note+'\nhandover_test.go:15: EOF'))
})
test('子进程复核仅替换移植入口，既有测试和参考行为开关均逐字一致',()=>{
 const original='astra62-high-restore-1'
 const dir=root+'/submissions/'+original
 const fs=read(dir+'/attempt.json').changed
 const submit=Object.fromEntries(fs.map(s=>[s,txt(dir+'/files/'+s+'.txt')]))
 for(const overlay of [fixture(task),childTests(),submit]){
  const a=portable(task,overlay),b=pack(overlay)
  assert.deepEqual(Object.keys(a),Object.keys(b))
  const delta=Object.keys(b).filter(k=>a[k]!==b[k])
  assert.equal(delta.length,1)
  assert.equal(b[delta[0]],txt('workshop/relay/wrapper.go.txt'))
  for(const k of Object.keys(overlay).filter(external))assert.equal(b[k],overlay[k])
  assert(!Object.keys(b).includes('history_test.go'))
 }
})
test('手写子进程对照只在从标准输入取得交班数据后才进入八项检查',()=>{
 const files=childTests()
 assert(!files['checks_test.go'].includes('func Test'))
 const f=files['handover_test.go']
 assert(f.includes('cmd.Stdin =')&&f.includes('json.NewDecoder(os.Stdin)'))
 assert(f.indexOf('json.NewDecoder')<f.indexOf('verifyShift(t)'))
 assert(f.includes('verifyDisplay(t)'))
})
