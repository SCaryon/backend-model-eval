import {series} from '../common.mjs'
import {inspect} from '../../lab/business/tests.mjs'
import {testVerdict} from '../../repair/judge/tests.mjs'
import {checks,names,secondary} from './catalog.mjs'
export function transfer(task,b,box,overlay){
 const variants=['control',...names(task)],samples={}
 for(const key of variants){
  samples[key]=b.probe?.image?series.map(n=>inspect(key,box('probe','probe-'+key+'-'+n,{Variant:key}),overlay)):[]
 }
 const rows=names(task).map(variant=>{
  const trio=samples[variant]
  const verdict=b.probe?.image?testVerdict(samples.control,trio):{state:'unavailable'}
  return {variant,name:checks[task][variant],...verdict,hits:trio.map(r=>r.hits),results:trio.map(r=>r.status)}
 })
 const valid=rows.every(v=>!['control','unavailable'].includes(v.state))
 const caught=rows.filter(v=>v.state==='caught')
 return {valid,detected:valid?caught.length:null,adjacent:valid?caught.filter(v=>secondary(task).includes(v.variant)).length:null,
  control:samples.control.map(v=>v.status),runs:variants.length*samples.control.length,rows}
}
