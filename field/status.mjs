// A read-only snapshot. Does not list credentials, prompts or conversation content.
import fs from 'node:fs'
import {join} from 'node:path'
import {dataDir,evidenceDir,configFile,phases} from './plan.mjs'
import {read,limits,stamp} from './lib.mjs'
import {folder,destination,fixtures,repeats,variants} from './diagnostic/spec.mjs'
const cfg=read(configFile)
console.log(stamp())
for(const phase of phases){
 const rows=cfg.jobs.filter(x=>x.phase===phase)
 const total={planned:rows.length,started:0,finished:0,submitted:0,measured:0,loads:0}
 const running=[],review=[],latest=[]
 for(const j of rows){
  const d=dataDir(j.id),e=evidenceDir(j.id)
  const f=join(d,'attempt.json')
  if(!fs.existsSync(f))continue
  total.started++
  const m=read(f)
  if(m.finishedAt){
   total.finished++
   if(m.submitted)total.submitted++
   else review.push([j.id,m.code,m.timedOut,m.problems,m.failures.slice(-2),m.stderrCategory])
   latest.push([m.finishedAt,j.id,Math.round(m.elapsedMS/1000),m.events])
  }else{
   const t=Date.now()
   const events=fs.readFileSync(join(d,'events.jsonl'),'utf8').trimEnd().split('\n').filter(Boolean)
   const last=events.length?JSON.parse(events.at(-1)):null
   const sec=Math.round((t-Date.parse(m.startedAt))/1000)
   running.push(j.id+' '+sec+'s, '+events.length+' events, last '+(last?.type??'-')+' '+Math.round(sec-((last?.ms??0)/1000))+'s ago')
  }
  if(fs.existsSync(join(e,'main.json.gz')))total.measured++
  for(let i=1;i<=limits.repeats;i++)if(fs.existsSync(join(e,'load-'+i+'.json.gz')))total.loads++
 }
 console.log(phase,total)
 if(running.length)console.log(running.join('\n'))
 if(review.length)console.log('need review',review)
 if(latest.length)console.log('latest',latest.sort().slice(-3))
}
if(fs.existsSync(folder)){
 const items=[...fixtures.map(id=>({id,task:id.slice(4)})),...cfg.jobs]
 const summary={scheduled:items.length,finished:0,executions:0,controls:fixtures.length,summaryWritten:fs.existsSync(join(folder,'summary.json'))}
 const partial=[]
 for(const {id,task} of items){
  const dir=destination(id),f=join(dir,'build.json.gz')
  if(!fs.existsSync(f))continue
  const expected=read(f).image?variants(task).length*repeats:0
  const count=fs.readdirSync(dir).filter(p=>p.endsWith('.json.gz')&&p!=='build.json.gz').length
  summary.executions+=count
  if(count===expected)summary.finished++
  else partial.push([id,count,expected])
 }
 console.log('supplemental tests, including controls',summary)
 if(partial.length)console.log('partial',partial)
}
