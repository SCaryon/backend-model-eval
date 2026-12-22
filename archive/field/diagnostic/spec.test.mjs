import test from 'node:test'
import assert from 'node:assert/strict'
import {decide,overlay,fixture,variants,omitted} from './spec.mjs'
const triple=r=>Array.from({length:3},()=>structuredClone(r))
const normal={ok:true,abnormal:false,failed:false,passed:['TestNew'],fails:[],lines:['new_test.go:20'],opportunities:0,applied:0}
const caught={...normal,ok:false,failed:true,passed:[],fails:['TestNew'],lines:['new_test.go:25'],opportunities:1,applied:1}
test('stable exercise, failure test and assertion are all required',()=>{
 assert.equal(decide(triple(normal),triple(caught)).state,'caught')
 for(const alter of [x=>x.applied=0,x=>x.abnormal=true,x=>x.fails=['TestOther'],x=>x.lines=['new_test.go:20'],x=>x.failed=false]){
  const bad=triple(caught)
  alter(bad[1])
  assert.equal(decide(triple(normal),bad).state,'review')
 }
 assert.equal(decide(triple(normal),triple({...caught,lines:['new_test.go:20']})).state,'review')
 assert.equal(decide(triple(caught),triple(caught)).state,'control')
})
test('missed, untouched and absorbed deviations are different observations',()=>{
 assert.equal(decide(triple(normal),triple(normal)).state,'untouched')
 assert.equal(decide(triple(normal),triple({...normal,opportunities:2})).state,'unchanged')
 assert.equal(decide(triple(normal),triple({...normal,opportunities:1,applied:1})).state,'missed')
})
test('the copy has an exact public boundary, keeps original test bytes and separates the history',()=>{
 for(const t of ['works','relay']){
  const src=fixture(t)
  const changed=overlay(t,src)
  assert(changed)
  assert.equal(variants(t).length,5)
  assert(omitted[t].length>=2)
  assert.deepEqual(src[t+'/known_test.go'],changed[t+'/known_test.go'])
  assert(!src[t+'/field_observe.go'])
 }
 const extra='package relay\nfunc Run(){}'
 assert.equal(overlay('relay',{...fixture('relay'),'relay/duplicate.go':extra}),null)
})
