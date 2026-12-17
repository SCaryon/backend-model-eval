import {batch,query,photo,zone,token,oldCursor,markToken} from '../business/oracle.mjs'
import {Tape} from '../business/tape.mjs'
import {grade} from '../business/grade.mjs'
import {suite as standard} from '../business/grade.mjs'
import {shaObj,series} from '../common.mjs'
import {testVerdict} from '../../repair/judge/tests.mjs'
import {inspect} from '../business/tests.mjs'
import {sampleNames,byName} from './models.mjs'
import assert from 'node:assert/strict'
export const groups={classic:'旧记录的相册类型',modern:'新记录的起点字段'}
export function cursorPlan(n,race=false){
 const t=new Tape(n)
 const k=['market','夜场','展/北'][n-1],v=zone(k)
 for(const g of Object.keys(groups)){
  t.group=g
  t.rooms=new Map()
  t.add('new',{},null,groups[g])
  t.post(batch(k,1,[photo('a',n),photo('b',n),photo('c',n)]))
  const first={Rev:1,Pos:1}
  const valid=g==='classic'?oldCursor(v,0,1,1):markToken(query(v),1,first)
  const broken=g==='classic'?token([k,null,'','0','1','1'],'p1.'):token({View:{Room:k},End:1,After:first})
  t.pull(query(v,0,0,1,valid),{offset:1},'兼容同范围的有效记录')
  t.pull(query(v,0,0,1,broken),{error:'cursor'},'损坏的记录应返回 ErrCursor')
  t.pull(query(v,0,0,1,valid),{offset:1},'有效记录再次使用')
 }
 const input={Ops:t.ops}
 return {input,facts:t.facts,signature:shaObj([n,race,input,t.facts])}
}
export function transfer(b,box,overlay){
 const panels={}
 for(const k of sampleNames)panels[k]=b.probe?.image?series.map(n=>inspect(k,box('probe','probe-'+k+'-'+n,{Variant:k}),overlay)):[]
 const rows=sampleNames.slice(1).map(k=>{
  const samples=panels[k]
  const v=b.probe?.image?testVerdict(panels.control,samples):{state:'unavailable'}
  return {variant:k,name:byName[k],...v,hits:samples.map(r=>r.hits),results:samples.map(r=>r.status)}
 })
 const valid=rows.every(r=>!['unavailable','control'].includes(r.state))
 return {valid,detected:valid?rows.filter(x=>x.state==='caught').length:null,rows,control:panels.control.map(r=>r.status),
  runs:Object.values(panels).flat().length}
}
export const suite={plan:cursorPlan,grade,groups,transfer}
export const standardWithProbes={...standard,transfer}
