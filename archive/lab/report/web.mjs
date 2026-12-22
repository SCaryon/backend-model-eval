import {txt} from '../common.mjs'
import {sample} from '../examples.mjs'
import {narrative,explain} from './story.mjs'
import {diffs,release,link,caseNames,labels,probeLabels} from './data.mjs'
import {glossary} from './csv.mjs'
import {paper} from './paper.mjs'
export const embed=o=>JSON.stringify(o).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026').replaceAll('\u2028','\\u2028').replaceAll('\u2029','\\u2029')
export function html(d,csv,review){
 const files=Object.fromEntries(d.rows.map(r=>[r.id,diffs(r.id,r.files.map(f=>f.path))]))
 const st=narrative(d)
 const content={d,files,st,explain,caseNames,labels,probeLabels,link,review,examples:sample(),csv,glossary}
 const map={payload:embed(content),style:txt('lab/report/screen.css')+'\n'+txt('lab/report/print.css'),release,script:txt('lab/report/ui.js'),print:paper(d,st,review)}
 return txt('lab/report/dashboard.html').replace(/<!--([a-z]+)-->/g,(a,key)=>{
  if(!Object.hasOwn(map,key))throw Error('unknown template slot '+key)
  return map[key]
 })
}
