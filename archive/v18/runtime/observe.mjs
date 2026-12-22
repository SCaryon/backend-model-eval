import fs from 'node:fs'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {request,at,raw,write,read,tree,series,hashes,shaObj,hash,stamp} from '../common.mjs'
import {build,inspectBuild,docker} from './build.mjs'
import {runBox,checkRun} from './box.mjs'
export function ledger(){
 return {seen:new Set(),boxes:0,intervals:[]}
}
export function serial(book,periods=[]){
 const times=book.intervals.slice().sort((a,b)=>a[0]-b[0])
 for(const [i,[a,b]] of times.entries()){
  assert(b>=a&&(i===0||a>=times[i-1][1]),'overlap between sessions')
  for(const [left,right] of periods)assert(b<=left||a>=right,'judged while developing')
 }
 return book.boxes
}
function business(suite,n,race,r,clean,plan){
 const alarm=race&&r.stderr.includes('WARNING: DATA RACE')
 const error=why=>({pass:false,race:alarm,reason:why,checks:0,observations:0,groups:{},issues:[]})
 if(!clean||alarm)return error(alarm?'数据竞争':r.oom?'内存耗尽':r.error==='ETIMEDOUT'?'运行超时':r.error??'程序退出 '+r.exit)
 let out
 try{out=JSON.parse(r.stdout)}catch{return error('输出不完整')}
 const rows=suite.grade(out,plan)
 assert(rows.length>0)
 const issues=[],groups={}
 for(const c of rows){
  assert(Object.hasOwn(suite.groups,c.group),c.group)
  const g=groups[c.group]??={points:0,bad:0,missing:0,observations:0}
  g.points++;g.observations+=c.n
  if(c.missing){g.missing++;continue}
  if(c.errors.length){
   g.bad++
   issues.push({id:c.id,group:c.group,key:c.key,errors:c.errors})
  }
 }
 const missing=rows.filter(c=>c.missing).length
 return {pass:!issues.length&&!missing,race:alarm,reason:missing?'缺少 '+missing+' 项观测':null,
  checks:rows.length,observations:rows.reduce((a,c)=>a+c.n,0),groups,issues,digest:shaObj(rows)}
}
export function observe({id,task,overlay,suite,options={},live=false,book}){
 assert(/^[a-z0-9-]+$/.test(id))
 if(live)assert.equal(docker('ps','-q'),'','another container is active')
 const list=[]
 const record=(key,fn)=>{
  const path=request(id,key)
  list.push(key+'.json.gz')
  if(live&&!fs.existsSync(path))write(path,fn())
  return read(path)
 }
 const b=record('build',()=>build(task,overlay,options))
 inspectBuild(b,task,overlay,options)
 let last=Date.parse(b.ended),runs=0
 function box(kind,key,input=null){
  const image=b[kind].image
  const r=record(key,()=>runBox(image,kind,input))
  assert(Date.parse(r.start)>=last)
  last=Date.parse(r.finished)
  for(const token of [r.box.id,r.box.name]){
   assert(!book.seen.has(token),'container reused')
   book.seen.add(token)
  }
  runs++;book.boxes++
  const clean=checkRun(r,image,kind,input)
  return {r,clean}
 }
 const trial=(n,race)=>{
  const p=suite.plan(n,race)
  const {r,clean}=box(race?'race':'main',race?'race':'main-'+n,p.input)
  return business(suite,n,race,r,clean,p)
 }
 const tested=options.tests?suite.self(b,b.test.image?box('test','self'):null):null
 const main=b.main.image?series.map(n=>trial(n,false)):[]
 const race=b.race?.image?trial(1,true):null
 const load=options.load?suite.measure(b,box):null
 const quality=options.transfer?suite.transfer(b,box,overlay):null
 const wins=main.filter(a=>a.pass).length
 const pass=wins===3&&(!tested||tested.pass)
 const recurring=(main[0]?.issues??[]).filter(x=>main.every(t=>t.issues.some(w=>w.key===x.key))).map(x=>x.key)
 const score={built:!!b.main.image,vet:b.vet?b.vet.exit===0:null,tested,main,race,quality,load,wins,pass,functional:pass&&race?.pass===true,ready:pass&&race?.pass===true&&(!load||load.pass),recurring}
 assert.deepEqual(tree(join(raw,id)),list.sort(),'unexpected trial records')
 const records=hashes(join(raw,id))
 const finished=new Date(last).toISOString()
 book.intervals.push([Date.parse(b.started),last])
 return {id,task,started:b.started,finished,runs,score,records,digest:shaObj(records)}
}
export function seriesProof(rows){
 return {started:rows[0].started,finished:rows.at(-1).finished,boxes:rows.reduce((s,r)=>s+r.runs,0),
  proof:shaObj(rows.map(({id,records})=>[id,records])),rows}
}
export function locked(path,value){
 if(!fs.existsSync(path))write(path,value)
 assert.deepEqual(read(path),value,'stored record changed: '+path)
 return value
}
export function guard(name,live,fn){
 if(!live)return fn()
 const file='.local/bench-180-active.json'
 assert(!fs.existsSync(file),'another phase is running')
 const state={pid:process.pid,name,started:stamp()}
 write(file,state)
 try{return fn()}finally{
  assert.deepEqual(read(file),state)
  fs.unlinkSync(file)
 }
}
