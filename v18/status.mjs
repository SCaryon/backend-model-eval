import fs from 'node:fs'
import {read,root,tasks,tickets} from './common.mjs'
import {configFile,dataDir,evidenceDir} from './pilot/plan.mjs'
import {trialFile} from './pilot/evaluate.mjs'
const cfg=read(configFile)
const state=fs.existsSync(trialFile)?read(trialFile):null
for(const task of tasks){
 const jobs=cfg.jobs.filter(x=>x.task===task)
 const started=jobs.map(j=>dataDir(j.id)+'/attempt.json').filter(f=>fs.existsSync(f)).map(read)
 console.log(tickets[task][0],jobs.length,'次计划，已启动',started.length,'完成',started.filter(x=>x.finishedAt).length,'合规',started.filter(x=>x.submitted).length)
 if(state)console.log('完整交付',state.decision[task].delivered,'/ 12')
}
const parent=evidenceDir('')
if(fs.existsSync(parent)){
 const paths=fs.readdirSync(parent).filter(p=>p.startsWith('case-'))
 console.log('匿名验收已归档',paths.reduce((s,p)=>s+fs.readdirSync(evidenceDir(p)).filter(k=>k.endsWith('.json.gz')&&k!=='build.json.gz').length,0),'次运行')
}
