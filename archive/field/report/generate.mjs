import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {dataset,out} from './data.mjs'
import {exportTables} from './tables.mjs'
import {markdown} from './notes.mjs'
import {web} from './web.mjs'
import {sha} from '../lib.mjs'

export function generate(d){
 const tables=exportTables(d)
 const html=web(d,tables)
 assert(!html.includes('<!-- insert:'))
 return {'summary.json':JSON.stringify(d,null,2)+'\n','README.md':markdown(d),'index.html':html,...tables}
}
export function emit(mode){
 assert(['pilot','write','check'].includes(mode))
 const pilot=mode==='pilot'
 const output=pilot?'.local/field-pilot':out
 const d=dataset(pilot?'pilot':'all')
 assert.equal(d.matrix.length,pilot?4:19)
 assert.equal(d.rows.length,d.matrix.length*6)
 assert(d.matrix.every(p=>p.works.n===3&&p.relay.n===3))
 assert.equal(d.rows.filter(r=>r.complete).length,d.total.complete)
 if(mode!=='check')fs.mkdirSync(output,{recursive:true})
 const files=generate(d)
 for(const [name,content] of Object.entries(files)){
  const f=join(output,name)
  if(mode!=='check')fs.writeFileSync(f,content,'utf8')
  assert.equal(sha(fs.readFileSync(f)),sha(content),'derived report has changed: '+name)
 }
 console.log('Verified',Object.keys(files).length,'outputs',d.meta.phase,d.total.n,'developments,',
  d.total.accepted,'accepted,',d.total.complete,'full,',d.stableTasks,'stable groups,',d.stable.length,'stable profiles,',d.meta.loads,'load trials')
 console.table(d.matrix.map(p=>({id:p.id,works:p.works.complete,relay:p.relay.complete,accepted:p.all.accepted,total:p.all.complete,
  time:Math.round(p.all.time.median),healthyP95:p.relay.dualP95?Math.round(p.relay.dualP95):null})))
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))emit(process.argv[2])
