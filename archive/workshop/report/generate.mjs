import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {read,txt,report,sha} from '../common.mjs'
import {verify} from '../results.mjs'
import {dataset} from './data.mjs'
import {narrative} from './story.mjs'
import {tables} from './csv.mjs'
import {abstract,markdown} from './markdown.mjs'
import {html} from './web.mjs'

const previous=()=>read('history/v1.5.0-sources.json.gz')['README.md']
export function build(v){
 const d=dataset(v),st=narrative(d),csv=tables(d)
 const title='# 后端模型评测\n\n',before=previous()
 assert(before.startsWith(title))
 const main=title+abstract(d,st)+'\n\n'+before.slice(title.length)
 const docs={'README.md':markdown(d,st),'index.html':html(d,csv),...csv}
 return {d,st,main,docs}
}
export function generate(mode){
 assert(['check','full','write'].includes(mode))
 const v=verify(mode==='full'?'full':'check')
 const {d,main,docs,st}=build(v)
 const outputs={'README.md':main,...Object.fromEntries(Object.entries(docs).map(([k,s])=>[join(report,k),s]))}
 for(const [file,data] of Object.entries(outputs)){
  if(mode==='write'){
   if(file==='README.md'){
    const old=txt(file)
    assert(old===previous()||old===data||old.startsWith('# 后端模型评测\n\n## v1.6.0')&&old.endsWith(previous().split('\n').slice(2).join('\n')))
   }
   fs.writeFileSync(file,data)
  }else if(mode==='check'&&file===report+'/index.html'&&!fs.existsSync(file))continue
  else assert.equal(sha(txt(file)),sha(data),'report no longer reproducible: '+file)
 }
 console.log(d.tag,mode,st.first,st.quality,st.expansion)
 console.log(st.second,st.third)
 console.log(mode==='full'?'Regraded '+d.totals.files+' source records and rebuilt reports.':'Rebuilt reports from tracked results.')
 return d
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))generate(process.argv[2])
