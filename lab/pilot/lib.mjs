export {read,sha,hash,tree,limits,write,stamp,base as taskDir} from '../common.mjs'
import {external} from '../../repair/lib.mjs'
export {external,forbidden} from '../../repair/lib.mjs'
export function eligible(task,p){
 return task==='desk'&&(external(p)||(!p.endsWith('_test.go')&&/^internal\/(?:book|bundle|catalog|feed|library|parcel|terminal)\/[A-Za-z][A-Za-z0-9_]{0,119}\.go$/.test(p)))
}
