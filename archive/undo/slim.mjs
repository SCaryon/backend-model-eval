import {read,root} from '../workshop/common.mjs'
import {cause,names} from '../workshop/business/catalog.mjs'
import assert from 'node:assert/strict'
const rows=['pilot','expansion'].flatMap(f=>read(root+'/'+f+'.json').rows)
const qc=new Map(['supplement','relay'].flatMap(f=>read(root+'/'+f+'.json').rows).filter(x=>x.original).map(r=>[r.original,r.score.quality]))
import {retained} from './catalog.mjs'
const selected={migrate:['scope','tail','same','last'],...retained}
for(const cohort of ['pilot','all']){
 let overall={n:0,valid:0,pairs:0,distinct:0,lost:0,originalCaught:0,keptCaught:0,drop:0}
 for(const [key,keep]of Object.entries(selected)){
  const trials=rows.filter(r=>r.job.task===key&&(cohort==='all'||r.job.phase==='pilot'))
  const valid=trials.map(r=>qc.get(r.job.id)??r.score.quality).filter(q=>q.valid)
  assert.equal(keep.filter(k=>cause[key].includes(k)).length,1)
  const points=valid.map(q=>{
   assert.deepEqual(q.rows.map(x=>x.variant),names(key))
   const omitted=q.rows.filter(x=>!keep.includes(x.variant)),left=q.rows.filter(x=>keep.includes(x.variant))
   assert.equal(omitted.length,4)
   assert(omitted.every(v=>v.state==='caught'))
   const newer=left.filter(v=>v.state==='caught').length
   assert.equal(q.detected-newer,4)
   overall.originalCaught+=q.detected;overall.keptCaught+=newer;overall.drop+=omitted.length
   return [q.detected,newer]
  })
  for(let i=0;i<points.length;i++)for(let j=0;j<i;j++){
   overall.pairs++
   const full=points[i][0]-points[j][0],half=points[i][1]-points[j][1]
   if(full)overall.distinct++
   if(full!==half)overall.lost++
  }
  overall.n+=trials.length;overall.valid+=valid.length
  console.log(cohort,key,'covered before and after',points.filter(p=>p[0]===8).length,points.filter(p=>p[1]===4).length,'out of',valid.length)
 }
 if(cohort==='all')assert.deepEqual(overall,{n:81,valid:80,pairs:1672,distinct:739,lost:0,originalCaught:611,keptCaught:291,drop:320})
 console.log(overall)
}
