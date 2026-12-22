import {join} from 'node:path'
import {read,tree} from '../field/lib.mjs'
import {txt} from '../lab/common.mjs'
export {read,tree,hash,sha,write,stamp,hashes} from '../field/lib.mjs'
export {anchors,profiles,official,raceBase,external,forbidden} from '../repair/lib.mjs'
export {txt,series,limits,shaObj,list,manifest} from '../lab/common.mjs'
export const version='1.6.0',tag='v'+version,home='workshop'
export const root='runs/workshop-160',raw=root+'/evidence',report='reports/workshop-160'
export const tickets={migrate:['C-211','换机续传'],restore:['R-407','中断恢复'],receipt:['B-552','重放回执']}
export const tasks=Object.keys(tickets)
export const base=t=>{if(!tasks.includes(t))throw Error('unknown project');return home+'/tasks/'+t}
export const request=(id,name)=>join(raw,id,name+'.json.gz')
export const at=(id,name)=>read(request(id,name))
export const size=t=>{
 const dir=base(t),files=tree(dir).filter(f=>f.endsWith('.go'))
 const lines=ff=>ff.reduce((s,f)=>s+txt(dir+'/'+f).trimEnd().split('\n').length,0)
 const source=files.filter(f=>!f.endsWith('_test.go'))
 return {files:files.length,lines:lines(files),production:lines(source),tests:lines(files)-lines(source)}
}
