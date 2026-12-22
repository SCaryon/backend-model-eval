import {names,txt,version} from '../lib.mjs'
import {download,sources} from './data.mjs'
import {groupNames} from '../judge/assess.mjs'
import {paper} from './paper.mjs'
import {stories} from './insights.mjs'
import {replay} from './replay.mjs'

const embed=v=>JSON.stringify(v).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026')
export function web(d,csv){
 const diffs=Object.fromEntries(d.rows.map(r=>[r.id,sources(r.id,r.task,r.files,true)]))
 const content=txt('report/web.html')
 const replacements={styles:txt('report/screen.css')+'\n'+txt('report/paper.css'),day:d.date,
  release:download,edition:version,script:txt('report/ui.js'),print:paper(d),payload:embed({d,diffs,csv,groupNames,names,stories:stories(d),replay:replay(d)})}
 return content.replace(/<!--([a-z]+)-->/g,(_,key)=>{
  if(!Object.hasOwn(replacements,key))throw Error('missing '+key)
  return replacements[key]
 })
}
