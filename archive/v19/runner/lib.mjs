import {basename,dirname} from 'node:path'
import {tasks,pathFor,packages,policy} from '../catalog.mjs'
export {read,sha,hash,tree,write,stamp} from '../../field/lib.mjs'
export const taskDir=t=>pathFor(t)
export const limits={bytesPerFile:1048576,maxNew:24,develop:policy.minutes*60}
export const external=k=>k.endsWith('_test.go')
export const forbidden=s=>/^\s*\/\/\s*(?:go:|\+build\b)/m.test(s)||/\bfunc\s+(?:TestMain|TestV19\w*)\s*\(/.test(s)
export const eligible=(t,k)=>tasks.includes(t)&&packages(t).includes(dirname(k))&&/^[a-zA-Z][A-Za-z0-9_]*\.go$/.test(basename(k))&&k!==dirname(k)+'/v19_private_test.go'
