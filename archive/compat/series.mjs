import {spawn} from 'node:child_process'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {read} from './catalog.mjs'
const [batch,...ids]=process.argv.slice(2)
assert.match(batch||'',/^[a-z0-9-]+$/)
const plan=read('runs/'+batch+'/plan.json')
assert(ids.length && new Set(ids).size===ids.length && ids.every(id=>plan.models.includes(id)))
const run=id=>new Promise((resolve,reject)=>{
 const child=spawn(process.execPath,['compat/collect.mjs',batch,id],{stdio:'inherit'})
 child.once('error',reject)
 child.once('exit',code=>resolve(code))
})
const results=await Promise.all(['agy','codex'].map(async tool=>{
 let failures=0
 const rows=ids.filter(id=>plan.candidates.find(x=>x.id===id).tool===tool)
 for(const id of rows){
  if(existsSync('runs/'+batch+'/'+id)){console.log(id,'already started, leave this series to its owner');break}
  const code=await run(id)
  if(code!==0){
   failures++
   console.log(id,'not submitted, see attempt.json')
   if(failures>=2)break
  }
 }
 return failures
}))
if(results.some(Boolean))process.exitCode=1
