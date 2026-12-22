import {txt} from '../common.mjs'
import {narrative,exampleText,illustration} from './story.mjs'
import {sources} from './data.mjs'
import {glossary} from './csv.mjs'
import {paper} from './paper.mjs'
export const embed=o=>JSON.stringify(o).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026').replaceAll('\u2028','\\u2028').replaceAll('\u2029','\\u2029')
export function html(d,csv){
 const st=narrative(d)
 const files=Object.fromEntries(d.rows.map(r=>[r.id,sources(r.task,r.id,r.files,true)]))
 const {x,y,pass,skip}=illustration(d)
 const example={...exampleText,highId:x.id,lowId:y.id,pass,skip}
 const map={payload:embed({d,st,files,csv,glossary,example}),release:d.release,
  style:txt('workshop/report/screen.css')+'\n'+txt('workshop/report/print.css'),
  script:txt('workshop/report/ui.js'),print:paper(d,st)}
 return txt('workshop/report/dashboard.html').replace(/<!--([a-z]+)-->/g,(full,k)=>{
  if(!Object.hasOwn(map,k))throw Error('unknown field '+k)
  return map[k]
 })
}
