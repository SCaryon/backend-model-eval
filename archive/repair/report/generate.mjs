import fs from 'node:fs'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {reports,hash} from '../lib.mjs'
import {verifyResults} from '../results.mjs'
import {inspectRaw} from '../crosscheck.mjs'
import {pilotDataset,dataset} from './data.mjs'
import {tables} from './csv.mjs'
import {markdown} from './notes.mjs'
import {web} from './web.mjs'

const mode=process.argv[2]
assert(['pilot','write','check','full'].includes(mode),'use pilot | write | check | full')
const preview=mode==='pilot',write=preview||mode==='write'
const dir=preview?'.local/repair-140-preview':reports
const {summary,complete}=preview?{summary:pilotDataset(),complete:true}:verifyResults(mode!=='check')
if(complete)console.log('Raw record cross-checks',inspectRaw(summary))
else console.log('轻量复核使用已封存的逐轮判定与原始证据索引。原始响应需在完整包内复算。')
const d=dataset(summary)
const csv=tables(d)
const out={...csv,'README.md':markdown(d)}
if(write||mode==='full'||fs.existsSync(join(dir,'index.html')))out['index.html']=web(d,csv)
if(write)fs.mkdirSync(dir,{recursive:true})
for(const [key,s] of Object.entries(out)){
 const path=join(dir,key)
 if(write)fs.writeFileSync(path,s)
 if(!fs.readFileSync(path).equals(Buffer.from(s)))throw Error('Report differs from recomputed data: '+key)
}
console.log('Verified',Object.keys(out).length,'reports,',d.tiers,'profiles,',d.total.n,'sessions, primary',d.total.primary,'both',d.total.ready,'allFour',d.total.allFour,'of',d.total.valid,'valid controls.')
console.log('Markdown SHA-256',hash(join(dir,'README.md')))
