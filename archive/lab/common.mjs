import fs from 'node:fs'
import {join} from 'node:path'
import {read,sha,tree,hash} from '../field/lib.mjs'
export {read,sha,hash,hashes,stamp,write,tree} from '../field/lib.mjs'
export {official,raceBase,anchors,profiles} from '../repair/lib.mjs'
export const version='1.5.0',root='runs/lab-150',report='reports/lab-150'
export const raw=join(root,'evidence'),sealed=join(root,'sealed')
export const tag='v'+version
export const oldTag='v1.4.0',oldRevision='7994f7daa2c50f4c521c5a7196dfe8858ff7d338'
export const limits={develop:2700,build:130,test:120,process:140,main:40,raceBuild:300,race:100,
 probe:15,probeOuter:25,outputMiB:4,bytesPerFile:1048576,maxNew:24,ram:192,raceRam:768,cpu:2,pids:128,repeats:3}
export const series=[1,2,3]
export const txt=p=>fs.readFileSync(p,'utf8')
export const shaObj=x=>sha(JSON.stringify(x))
export const filesFrom=dir=>Object.fromEntries(tree(dir).map(p=>[p,fs.readFileSync(join(dir,p))]))
export const manifest=paths=>Object.fromEntries([...new Set(paths)].sort().map(p=>[p,hash(p)]))
export const list=(...dirs)=>dirs.flatMap(d=>tree(d).map(f=>join(d,f)))
export const routes={folio:'旧链接再现',stream:'订阅切换',desk:'离线交付台'}
export const base=t=>t==='desk'?'lab/desk':'repair/tasks/'+t
export const request=(job,kind)=>join(raw,job,kind+'.json.gz')
export const at=(job,kind)=>read(request(job,kind))
export const item=(v,k)=>Object.hasOwn(v,k)?v[k]:null
