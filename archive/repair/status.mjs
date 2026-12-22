import fs from 'node:fs'
import {join} from 'node:path'
import {read,tree} from './lib.mjs'
import {configFile,dataDir,evidenceDir} from './plan.mjs'
import {decisionFile} from './audit.mjs'
const cfg=read(configFile)
for(const phase of ['pilot','remaining']){
 if(phase==='remaining'&&!fs.existsSync(decisionFile))continue
 const jobs=cfg.jobs.filter(j=>j.phase===phase&&(phase==='pilot'||read(decisionFile).allowed.includes(j.task)))
 const inProgress=[],needs=[],totals={phase,planned:jobs.length,finished:0,submitted:0,runs:0,judged:0}
 for(const j of jobs){
  const f=join(dataDir(j.id),'attempt.json')
  if(!fs.existsSync(f))continue
  const a=read(f)
  if(!a.finishedAt){
   inProgress.push([j.id,Math.round((Date.now()-Date.parse(a.startedAt))/1000)+'s',a.events,a.failures.slice(-1)])
   continue
  }
  totals.finished++
  if(a.submitted)totals.submitted++
  else needs.push([j.id,a.problems,a.failures.slice(-2),a.stderrCategory])
  if(!fs.existsSync(evidenceDir(j.id)))continue
  const list=tree(evidenceDir(j.id))
  if(!list.includes('build.json.gz'))continue
  const b=read(evidenceDir(j.id)+'/build.json.gz')
  totals.runs+=list.length-1
  const count=(b.test.image?1:0)+(b.main.image?3:0)+(b.race?.image?1:0)+(b.probe?.image?15:0)
  if(count===list.length-1)totals.judged++
 }
 console.log(totals,inProgress,needs)
}
