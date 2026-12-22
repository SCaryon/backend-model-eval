import {join} from 'node:path'
import {read,tree} from '../field/lib.mjs'
import {txt} from '../lab/common.mjs'
export {read,tree,hash,sha,write,stamp,hashes} from '../field/lib.mjs'
export {profiles,official,raceBase,external,forbidden} from '../repair/lib.mjs'
export {txt,series,shaObj,list,manifest} from '../lab/common.mjs'
export const version='1.8.0',tag='v'+version,home='v18'
export const root='runs/bench-180',raw=root+'/evidence',report='reports/bench-180'
import {base} from './catalog.mjs'
export {base,tasks,tickets,regular,pilot} from './catalog.mjs'
export const request=(id,name)=>join(raw,id,name+'.json.gz')
export const at=(id,name)=>read(request(id,name))
export const size=t=>{
 const dir=base(t),files=tree(dir).filter(f=>f.endsWith('.go'))
 const lines=ff=>ff.reduce((s,f)=>s+txt(dir+'/'+f).trimEnd().split('\n').length,0)
 const source=files.filter(f=>!f.endsWith('_test.go'))
 return {files:files.length,lines:lines(files),production:lines(source),tests:lines(files)-lines(source)}
}
import {limits as old} from '../lab/common.mjs'
export const limits={...old,load:14,loadCPU:1,loadMiB:96,heapMiB:68,streamMiB:64}
