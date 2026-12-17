import {join} from 'node:path'
import {read,tree} from '../field/lib.mjs'
import {txt} from '../lab/common.mjs'
export {read,tree,hash,sha,write,stamp,hashes} from '../field/lib.mjs'
export {profiles,official,raceBase,external,forbidden} from '../repair/lib.mjs'
export {txt,series,limits,shaObj,list,manifest} from '../lab/common.mjs'
export const version='1.7.0-pilot',tag='v'+version,home='undo'
export const root='runs/undo-170',raw=root+'/evidence',report='reports/undo-170'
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
