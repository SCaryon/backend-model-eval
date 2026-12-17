import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {read} from '../field/lib.mjs'
export {sha,stamp,hash,hashes,tree,read,write} from '../field/lib.mjs'
export const home='runs/repair-140', reports='reports/repair-140'
export const tasks=['folio','stream'], toolNames=['codex','agy']
export const names={folio:'旧链接再现',stream:'订阅切换'}
export const version='1.4.0', profiles=read('compat/plan.json').candidates
export const anchors=['astra63-low','astra63-high','neon-low','neon-high']
export const limits={develop:2700,build:130,test:120,process:140,main:40,raceBuild:300,race:100,
 probe:15,probeOuter:25,outputMiB:4,bytesPerFile:1048576,maxNew:24,ram:192,raceRam:768,cpu:2,pids:128,repeats:3}
export const variants={folio:{gap:'撤回再发布',memo:'热缓存残留',member:'成员退出后重入',export:'历史导出漏算已翻过作品'},
 stream:{cancel:'在途未收到取消',pending:'排队票据误报成功',detach:'旧会话抹掉新路由',join:'退出漏等历史会话'}}
export const oldTests={folio:['TestFirstEdition','TestBookmarkAndEdit','TestReaderErrors'],stream:['TestNormalQueue','TestRouting','TestCanceledOffer']}
export const cases=t=>['control',...Object.keys(variants[t])]
export const taskDir=t=>{assert(tasks.includes(t));return 'repair/tasks/'+t}
export const source=(t,p)=>readFileSync(taskDir(t)+'/'+p,'utf8')
export const txt=p=>readFileSync('repair/'+p,'utf8')
export const external=p=>/^[A-Za-z][A-Za-z0-9_]{0,114}_test\.go$/.test(p)&&p!=='history_test.go'
export function eligible(t,p){
 const folders=t==='folio'?'link|reader|shelf':'delivery|routes|spool'
 return external(p)||(!p.endsWith('_test.go')&&new RegExp('^internal/('+folders+')/[A-Za-z][A-Za-z0-9_]{0,119}\\.go$').test(p))
}
export const forbidden=code=>/^\s*\/\/\s*(?:go:|\+build\b)/m.test(code)||/\bfunc\s+(?:TestMain|Example\w*)\s*\(/.test(code)
export const raceBase='golang:1.24.3-bookworm@sha256:29d97266c1d341b7424e2f5085440b74654ae0b61ecdba206bc12d6264844e21'
export const official='https://github.com/SCaryon/backend-model-eval'
