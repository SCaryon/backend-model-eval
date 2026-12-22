import assert from 'node:assert/strict'
import {Tape} from '../../lab/business/tape.mjs'
import {plan as baseline} from '../../lab/business/scenarios.mjs'
import {shaObj,series} from '../common.mjs'
import {groups,names} from './catalog.mjs'

export class Script extends Tape{
 constructor(task,n){super(n);this.task=task;this.scenes=[];this.totalRestarts=0}
 start(group,why){
  assert(Object.hasOwn(groups(this.task),group))
  this.group=group;this.rooms=new Map();this.receiver=null
  this.shifted=false
  this.scenes.push(this.add('new',{},null,why))
 }
 restart(Room='',Full=false,note='在新进程从交班文件接续'){
  assert((Full||Room)&&!this.shifted)
  if(Room)this.rooms=new Map([[Room,this.room(Room)]])
  if(Full)assert(this.receiver)
  this.shifted=true
  this.add('restart',{Room,Full},{Fresh:true,Desk:!!Room,Dock:Full},note)
  this.totalRestarts++
 }
 build(race){
  assert(series.includes(this.n))
  const prior=baseline(this.n,race)
  const input={Ops:[...this.ops,...prior.input.Ops]}
  const facts=[...this.facts,...prior.facts.map(f=>({...f,group:'guard'}))]
  assert.equal(facts.length,input.Ops.length)
  assert.equal(new Set(facts.map(f=>f.id)).size,facts.length)
  for(const k of [...names(this.task),'chain'])assert(this.markers.has(k))
  const meta={n:this.n,race,task:this.task,checks:facts.length,scenes:this.scenes.length,restarts:this.totalRestarts,
   observations:facts.reduce((a,r)=>a+(r.parallel?.length??1),0),
   points:{...Object.fromEntries(this.markers),guard:prior.facts.length},guard:prior.signature,
   input:shaObj(input),expect:shaObj(facts)}
  return {input,facts,meta,signature:shaObj(meta)}
 }
}
