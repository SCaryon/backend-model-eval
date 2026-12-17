// v1.1.0 reports and trial data remain immutable. Its original programs are in
// the release ZIP. Never compare a historical judgment with today's runner.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {hash,digest} from './catalog.mjs'
const zip='output/后端模型多档实测-完整包.zip'
const manifest='reports/effort-101/sha256.txt'
let old
export function historicalHash(path) {
 if(!old) {
  assert.equal(hash(manifest),'749f9009f60f24b2f992b0357102b025582d515cbb57b435bfa218cd56d59c90')
  old=new Map(readFileSync(manifest,'utf8').trimEnd().split('\n').map(s=>[s.slice(66),s.slice(0,64)]))
 }
 assert(old.has(path),'path not present in the released v1.1.0 manifest: '+path)
 return old.get(path)
}
export function verifyArchive(){
 assert.equal(hash(zip),'4f8f2fc0de5311d34322d68d711f4f37feaff8cd1806002505cf550a240b91fe')
 historicalHash('README.md')
}
export function archivedBytes(path){
 assert(/^(README\.md|compat\/[a-zA-Z0-9._/-]+)$/.test(path)&&!path.includes('..'))
 // With Info-ZIP '*' also matches '/', so exclude nested READMEs.
 const args=['-p',zip,'*/'+path]
 if(path==='README.md')args.push('-x','*/*/README.md')
 const buf=execFileSync('unzip',args,{maxBuffer:1024*1024*8})
 assert.equal(digest(buf),historicalHash(path))
 return buf
}
