import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {loadData} from '../judge/run.mjs'
import {loads} from '../judge/relay.mjs'
import {dataDir,evidenceDir} from '../plan.mjs'
import {label,efforts,families,sources,download} from './data.mjs'
import {findings,controls,performanceStats,worksExample,familyFootprint,sharedScope,effortUsage,diagnosticTime} from './notes.mjs'
import {paper} from './paper.mjs'
import {diagnosticText,diagnosticSummary,examplesOfMiss,testCaution} from './diagnostic.mjs'
const read=f=>readFileSync(f,'utf8')
const json=value=>JSON.stringify(value).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026').replaceAll('\u2028','\\u2028').replaceAll('\u2029','\\u2029')
export function timeline(plan,trace){
 const receipts=new Set()
 const a=[],b=[],calls=[]
 const ids=new Set(plan.Input.map(j=>JSON.stringify([j.Job.Merchant,j.Job.ID])))
 const impaired=new Set(plan.Input.filter(j=>plan.Down[j.Job.Merchant]).map(j=>JSON.stringify([j.Job.Merchant,j.Job.ID])))
 const byMerchant=Object.fromEntries(Object.entries(plan.Down).map(([name,ready])=>[name,{
  ready,total:new Set(plan.Input.filter(j=>j.Job.Merchant===name).map(j=>j.Job.ID)).size,delivered:[],attempts:[]
 }]))
 for(const x of [...trace.Calls].sort((a,b)=>a.End-b.End)){
  calls.push(x.Start)
  const merchant=byMerchant[x.Job.Merchant]
  if(merchant)merchant.attempts.push(x.Start)
  const key=JSON.stringify([x.Job.Merchant,x.Job.ID])
  if(!x.End||x.End>trace.Return||x.Cancelled||![200,204].includes(x.Status)||receipts.has(key)||!ids.has(key))continue
  receipts.add(key)
  if(merchant)merchant.delivered.push(x.End)
  ;(impaired.has(key)?b:a).push(x.End)
 }
 calls.sort((x,y)=>x-y)
 return {a,b,calls,good:ids.size-impaired.size,bad:impaired.size,done:trace.Return,byMerchant}
}
export function payload(d,tables){
 const sourcesByID={},traces={},load=loads()
 for(const r of d.rows){
  sourcesByID[r.id]=Object.fromEntries(r.changed.detail.map(o=>[o.file,read(join(dataDir(r.id),'files',o.file+'.txt'))]))
  if(r.task==='relay'&&r.reps?.length){
   const data=loadData(evidenceDir(r.id),r.task)
   traces[r.id]=data.rounds.map((z,i)=>r.reps[i].failure?null:JSON.parse(z.stdout).Traces.map((t,j)=>timeline(load[j],t)))
  }
 }
 const f=findings(d)
 return {...d,advice:f.advice.map(([goal,p,note])=>[goal,p?.id,note]),effortNote:f.effort,message:f.message,weak:f.weak,controls:controls(),perf:performanceStats(d),diagnosticText:diagnosticText(d),
  changes:f.changes,effortUsage:effortUsage(d),caution:testCaution(d),examples:examplesOfMiss(d),diagnosticSummary:diagnosticSummary(d),diagnosticTime:diagnosticTime(d),worksExample:worksExample(d),familyFootprint:familyFootprint(d),scope:sharedScope(d),
  label,efforts,families,sources,download,traces,downtimes:load.map(v=>v.Down),sourcesByID,csv:{summary:tables['comparison.csv'],detail:tables['attempts.csv'],tests:tables['tests.csv']}}
}
export function web(d,tables){
 const template=read('field/report/web.html')
 const values={data:json(payload(d,tables)),paper:paper(d),css:read('field/report/screen.css'),print:read('field/report/paper.css'),app:read('field/report/ui.js')}
 return template.replace(/<!--\s*insert:([a-z]+)\s*-->/g,(_,k)=>values[k])
}
