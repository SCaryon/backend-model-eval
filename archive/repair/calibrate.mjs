import assert from 'node:assert/strict'
import fs from 'node:fs'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {home,tasks,cases,write,read,hash,sha,stamp} from './lib.mjs'
import {reference,fixture} from './control/source.mjs'
import {evidence} from './judge/run.mjs'
import {docker} from './judge/build.mjs'
import {validateDetector,location} from './canary.mjs'
export const controlFile=home+'/calibration.json'
const signs={
 folio:{starter:'memo',gap:'gap',member:'member',memo:'memo',export:'export'},
 stream:{starter:'single',cancel:'pool',pending:'single',detach:'pool',join:'board'}
}
export function controlFiles(task,v){
 return v==='starter'?{}:{...reference(task,v),...(v==='control'?fixture(task):{})}
}
export function verifyControl(t,v,s){
 assert(s.built&&s.self.old&&s.vet&&s.main.length===3&&s.race,'missing basic evidence')
 if(v==='control'){
  assert(s.primary&&s.ready)
  assert(s.quality.valid&&s.quality.detected===4,'a planted regression went undetected')
  for(const r of s.quality.rows)assert(r.hits.every(n=>n>0))
 }else{
  assert(!s.primary)
  assert(s.main.every(r=>!r.reason&&r.groups[signs[t][v]]?.failed>0),'expected failure not found: '+t+' '+v)
  assert(s.recurring.length>0)
 }
}
export function calibration(live=false){
 const detector=validateDetector()
 const used=new Set(detector.flatMap(r=>[r.box.id,r.box.name]))
 const intervals=detector.map(r=>[Date.parse(r.start),Date.parse(r.finished)])
 const rows=[]
 for(const t of tasks)for(const v of ['control','starter',...cases(t).slice(1)]){
  const key=t+'-'+v
  if(live){
   assert.equal(docker('ps','-q'),'','keep any unrelated workloads intact and wait')
   console.log(stamp(),'control',key)
  }
  const result=evidence(t,join(home,'controls',key),controlFiles(t,v),
   {live,used,intervals,control:true,skipProbe:v!=='control'})
  const s=result.score
  if(live)console.log(key,s.wins,'race',s.race?.pass,'checks',s.main.map(a=>a.issues.length),'caught',s.quality.detected)
  verifyControl(t,v,s)
  rows.push({task:t,case:v,digest:sha(JSON.stringify(result.records)),runs:result.runs,
   wins:s.wins,recurring:s.recurring,race:s.race.pass,quality:s.quality.detected})
 }
 intervals.sort((a,b)=>a[0]-b[0])
 for(let i=1;i<intervals.length;i++)assert(intervals[i][0]>=intervals[i-1][1],'control overlap')
 return {detector:hash(location),boxes:used.size/2,rows,last:new Date(intervals.at(-1)[1]).toISOString()}
}
export function checkControls(){
 const c=calibration()
 assert.deepEqual(read(controlFile),c)
 return c
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const mode=process.argv[2]
 assert(['run','check'].includes(mode))
 if(mode==='run'&&!fs.existsSync(controlFile))write(controlFile,calibration(true))
 const c=checkControls()
 console.log('calibrated',c.rows.length,'implementations,',c.boxes,'containers',hash(controlFile))
}
