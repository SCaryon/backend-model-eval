import {transplant} from './backtest.mjs'
// Rebuild a sealed case without making any model calls or replacing any log.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {unpack} from '../sources/bundle.mjs'
import {tasks} from '../catalog.mjs'
import {write} from '../../field/lib.mjs'
import {external} from '../runner/lib.mjs'
import {probe} from '../runner/box.mjs'
import {checked,changes} from '../controls/probes.mjs'
import {decide,verify} from '../runner/judge.mjs'
import {basics} from './audit.mjs'
import {diagnostics} from './artifacts.mjs'

const [op,selector]=process.argv.slice(2)
assert(['controls','case'].includes(op)&&selector,'specify controls im3 or case <anonymous-id>')
const cfg=basics()
unpack(true)
const dir=fs.mkdtempSync(join(tmpdir(),'replayed-v19-'))
console.log('Fresh evidence directory',dir)
if(op==='controls'){
 assert(tasks.includes(selector)||selector==='all')
 for(const task of selector==='all'?tasks:[selector]){
  const ctl={}
  for(const kind of ['before','after','variant','mutant']){
   const record=probe(task,kind==='before'?'before':'after',changes(task,kind),true,kind==='after')
   ctl[kind]=record
   console.log(task,kind,record.results.map(x=>x.code))
  }
  write(join(dir,task+'.json.gz'),ctl)
  checked(task,ctl)
 }
}else{
 const all=diagnostics(verify(cfg),cfg)
 const group=selector==='all'?all:all.filter(x=>x.v.id===selector)
 assert(group.length,'unknown anonymous identifier')
 for(const {v,changes:files,diagnostic} of group){
  const {id,task,status}=v
  if(status!=='ready'&&!diagnostic){console.log(id,status,'no runnable submission');continue}
  const part=self=>Object.fromEntries(Object.entries(files).filter(([p])=>external(p)===self))
  const record={id,task,status:'ready',
   exam:probe(task,'before',part(false)),self:probe(task,'before',files,false),
   backtest:transplant(task,part(true))}
  write(join(dir,id+'.json.gz'),record)
  const replay=decide({id,task,status:'ready',changes:files},record,cfg)
  const expected=diagnostic||v
  console.log(id,task,replay.delivered,replay.regression,replay.issues)
  for(const k of ['delivered','regression','issues','newTests']){
   const canonical=a=>Array.isArray(a)?a.slice().sort():a
   assert.deepEqual(canonical(replay[k]),canonical(expected[k]),id+' '+k+' diverged, inspect the fresh evidence')
  }
 }
}
