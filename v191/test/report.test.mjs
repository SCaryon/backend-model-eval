import {test}from 'node:test'
import assert from 'node:assert/strict'
import {summary,pair,csv}from '../report/data.mjs'
const models=[{family:'demo',effort:'low',model:'a'},{family:'demo',effort:'high',model:'b'}]
const tasks=['a','b','c','d','e']
const rows=()=>tasks.flatMap((task,i)=>models.map(({model},j)=>({task,model,
 delivered:(j?[false,true,true,null,false]:[true,false,true,true,false])[i],seconds:i===3?0:i+1})))
test('paired gains, losses, missing observations and waits have separate denominators',()=>{
 const [a,b]=summary(rows(),models,tasks)
 const r=pair(a,b)
 assert.deepEqual([r.both,r.gain,r.loss,r.neither,r.missing],[['c'],['b'],['a'],['e'],['d']])
 assert.equal(r.n,4)
 assert.equal(r.delta,0)
 assert.equal(b.fast,2.5)
 assert.equal(b.output,null)
})
test('unknown model results cannot masquerade as paired observations',()=>{
 const input=rows()
 const no=summary(input.map(x=>({...x,delivered:null})),models,tasks)
 assert.equal(pair(...no).delta,null)
 input[0]=input[1]
 assert.throws(()=>summary(input,models,tasks))
})
test('invalid CSV widths are rejected',()=>assert.throws(()=>csv([['a','b'],[1]])))
