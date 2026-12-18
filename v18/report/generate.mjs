import fs from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {report,root,read,hash,sha,txt,tree} from '../common.mjs'
import {dataset} from './data.mjs'
import {markdown,verdict} from './text.mjs'
import {dashboard} from './dashboard.mjs'
import {tables} from './tables.mjs'

export function build(d){
 const note=txt('v18/report/findings.md').trim()
 return {'README.md':markdown(d,note),'index.html':dashboard(d,note).replace(/[ \t]+$/gm,''),...tables(d)}
}
export function manifest(docs){
 const inputs=[...tree('v18').map(p=>'v18/'+p),
  ...tree(root).filter(k=>!k.startsWith('evidence/')).map(k=>root+'/'+k)]
 const entries=Object.fromEntries(inputs.map(p=>[p,hash(p)]))
 for(const [path,text] of Object.entries(docs))entries[report+'/'+path]=sha(text)
 return Object.keys(entries).sort().map(p=>entries[p]+'  '+p+'\n').join('')
}
export function evidence(){
 const sources=[read(root+'/controls.json'),read(root+'/blind.json')]
 const items=sources.flatMap(a=>a.rows.flatMap(r=>Object.entries(r.records).map(([k,h])=>[root+'/evidence/'+r.id+'/'+k,h])))
 assert.equal(new Set(items.map(x=>x[0])).size,items.length)
 return items.sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,h])=>h+'  '+k+'\n').join('')
}
export function generate(mode){
 assert(['check','write'].includes(mode))
 const d=dataset(),docs=build(d)
 docs['evidence.sha256']=evidence()
 docs['sha256.txt']=manifest(docs)
 if(mode==='write')fs.mkdirSync(report,{recursive:true})
 for(const [name,text] of Object.entries(docs)){
  const file=report+'/'+name
  if(mode==='write')fs.writeFileSync(file,text)
  assert.equal(sha(txt(file)),sha(text),file+' cannot be reproduced')
 }
 console.log(verdict(d),d.boxes,'次候选验收')
 console.table(d.sections.flatMap(s=>s.groups.map(p=>({工单:s.ticket,档位:p.label,功能:p.functional,交付:p.delivered,可评分:p.valid,全检出:p.complete,检出数:p.hits,负载轮数:p.load.rounds,负载达标:p.load.wins,开发秒:Math.round(p.dev)}))))
 return d
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))generate(process.argv[2])
