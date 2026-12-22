import {base,tasks,root} from '../catalog.mjs'
import {probe} from '../runner/box.mjs'
import {checked,changes,tests} from './probes.mjs'
import {write} from '../../field/lib.mjs'
import assert from 'node:assert/strict'
for(const t of process.argv.length===2?tasks:process.argv.slice(2)){
 assert(tasks.includes(t))
 const record={}
 for(const kind of ['before','after','variant','mutant']){
  const x=probe(t,kind==='before'?kind:'after',changes(t,kind),true,kind==='after')
  write(base+'/tmp/'+t+'-'+kind+'.json',x,true)
  record[kind]=x
  console.log(t,kind,x.image.error?.slice(-350)||x.results.map(r=>r.code?tests(r,'FAIL').join(',')||r.code:'OK').join(' '))
 }
 checked(t,record)
 write(root+'/controls/'+t+'.json.gz',record)
}
