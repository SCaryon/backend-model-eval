import fs from 'node:fs'
import assert from 'node:assert/strict'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {report,txt,read,sha} from '../common.mjs'
import {verify} from '../results.mjs'
import {rawAudit} from '../crosscheck.mjs'
import {dataset} from './data.mjs'
import {tables} from './csv.mjs'
import {review} from './review.mjs'
import {markdown,abstract} from './markdown.mjs'
import {html} from './web.mjs'

export function build(v){
 const d=dataset(v),e=review(d),csv=tables(d)
 const before=read('history/v1.4.0-sources.json.gz')['README.md']
 const title='# 后端模型评测\n\n'
 assert(before.startsWith(title))
 const main=title+abstract(d,e)+'\n\n'+before.slice(title.length)
 const docs={'README.md':markdown(d,e),'index.html':html(d,csv,e),...csv}
 return {d,docs,main}
}
export function generate(mode){
 assert(['write','check','full'].includes(mode))
 const input=verify(mode==='full'?'full':'check')
 if(mode==='full')console.log('Independent checks',rawAudit())
 const {d,main,docs}=build(input)
 const outputs={'README.md':main,...Object.fromEntries(Object.entries(docs).map(([k,v])=>[join(report,k),v]))}
 for(const [file,bytes] of Object.entries(outputs)){
  if(mode==='write'){
   if(file==='README.md'){
    const prev=read('history/v1.4.0-sources.json.gz')['README.md']
    assert(txt(file)===prev||txt(file)===bytes||txt(file).startsWith('# 后端模型评测\n\n## v1.5.0'))
   }
   fs.writeFileSync(file,bytes)
  }else if(mode==='check'&&!fs.existsSync(file)&&file===report+'/index.html')continue
  else assert.equal(sha(txt(file)),sha(bytes),'report no longer reproducible: '+file)
 }
 console.log(d.tag,mode,d.x.ready,'extended passes,',d.total.ready,'pilot passes,',d.total.caught,'original cases after correction,',d.total.near,'adjacent cases,',d.total.clean,'both cursor checks.')
 console.log(mode==='full'?'Regraded all 1,390 evidence files and rebuilt the reports.':'Rebuilt summaries and reports from the tracked observations.')
 return d
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))generate(process.argv[2])
