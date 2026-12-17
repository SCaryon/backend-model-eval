import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join} from 'node:path'
import {sha,read,write,limits,cases,hashes,tree,external,raceBase} from '../lib.mjs'
import {instrument} from '../control/source.mjs'
import {build,fingerprint,imagePattern} from './build.mjs'
import {runBox} from './box.mjs'
import {assess,plan} from './assess.mjs'

const fileOf=(dir,k)=>join(dir,k+'.json.gz')
export const series=Array.from({length:limits.repeats},(_,i)=>i+1)
export function evidence(task,dir,files,{live=false,control=false,skipProbe=false,used=new Set(),intervals=[]}={}){
 const expected=[]
 const record=(k,action)=>{
  const path=fileOf(dir,k)
  expected.push(k+'.json.gz')
  if(live&&!fs.existsSync(path))write(path,action())
  return read(path)
 }
 const b=record('build',()=>build(task,files,{control,skipProbe}))
 assert.equal(b.task,task)
 assert.deepEqual(b.content,fingerprint(files))
 assert.equal(b.platform,'linux/arm64')
 assert.match(b.compiler,/go1\.24\.3 /)
 assert(Date.parse(b.ended)>=Date.parse(b.started))
 assert.equal(!!b.main.image,!!b.race)
 if(b.race)assert.equal(b.race.base,raceBase)
 for(const k of ['test','main','race','probe','vet']){
  const x=b[k];if(!x)continue
  assert.equal(typeof x.log,'string')
  if(x.log.length<12000)assert.equal(sha(x.log),x.digest)
  if(k!=='vet')assert.equal(x.exit===0,!!x.image)
  if(x.image)assert.match(x.image,imagePattern)
 }
 const added=Object.fromEntries(Object.entries(files).filter(([p])=>external(p)))
 assert.equal(!!b.probe,!skipProbe&&!!Object.keys(added).length)
 if(b.probe)assert.deepEqual(b.probe.overlay,fingerprint(instrument(task,added)))
 let last=Date.parse(b.ended)
 const box=(kind,k,payload)=>{
  const run=record(k,()=>runBox(b[kind].image,kind,payload))
  for(const id of [run.box.id,run.box.name]){
   assert(!used.has(id),'container reused')
   used.add(id)
  }
  assert(Date.parse(run.start)>=last,k+' chronology')
  last=Date.parse(run.finished)
  intervals.push([Date.parse(run.start),last])
  return run
 }
 const test=b.test.image?box('test','test',null):null
 const main=b.main.image?series.map(n=>box('main','main-'+n,plan(task,n).input)):[]
 const race=b.race?.image?box('race','race',plan(task,1,true).input):null
 const probe={}
 if(b.probe?.image)for(const variant of cases(task)){
  probe[variant]=series.map(n=>box('probe',variant+'-'+n,{Task:task,Variant:variant}))
 }
 assert.deepEqual(tree(dir),expected.sort(),'unexpected evidence')
 const ev={build:b,test,main,race,probe}
 const score=assess(task,files,ev)
 return {score,records:hashes(dir),started:b.started,finished:new Date(last).toISOString(),runs:expected.length-1}
}
