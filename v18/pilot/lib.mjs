import {tasks,external} from '../common.mjs'
export {read,sha,hash,tree,limits,write,stamp,base as taskDir,external,forbidden} from '../common.mjs'
export function eligible(task,p){
 return tasks.includes(task)&&(external(p)||(!p.startsWith("internal/stream/")||task==="stream")&&(!p.endsWith('_test.go')&&/^internal\/(?:stream|book|bundle|catalog|feed|library|parcel|terminal)\/[A-Za-z][A-Za-z0-9_]{0,119}\.go$/.test(p)))
}
