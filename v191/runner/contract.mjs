import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join,resolve} from 'node:path'
import {read,hashes,validPath,targets,version} from './lib.mjs'
export function contract(dir){
 const c=read(join(dir,'contract.json'))
 assert.equal(c.version,version)
 const spec={dir:resolve(dir,'starter'),starter:c.starter,packages:{}}
 assert.deepEqual(spec.starter,hashes(spec.dir))
 for(const p of targets(c)){
  const {history,required}=c.packages[p]
  const hidden=fs.readFileSync(join(dir,'hidden',validPath(p),'checks.go.txt'),'utf8')
  assert(required.length&&required.every(n=>/^TestV19\w+$/.test(n)&&hidden.includes('func '+n+'(')))
  assert(history.every(n=>/^Test\w+$/.test(n)&&!required.includes(n)))
  assert(!Object.hasOwn(c.starter,p+'/v19_private_test.go'))
  spec.packages[p]={history,required,hidden}
 }
 return spec
}
