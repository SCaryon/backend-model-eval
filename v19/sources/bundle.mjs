import {tmpdir} from 'node:os'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {base,root,tasks,pathFor} from '../catalog.mjs'
import {hashes,sha,read,write} from '../../field/lib.mjs'
import {assemble} from './assemble.mjs'
export const archive=root+'/materials.json.gz'
const sides=['before','after']
export function pack(){
 const trees={},objects={}
 for(const t of tasks){
  trees[t]={}
  for(const side of sides){
   const dir=pathFor(t,side),files=hashes(dir)
   const fresh=fs.mkdtempSync(join(tmpdir(),'v19-snapshot-'))
   assert.deepEqual(assemble(t,side,fresh),files)
   trees[t][side]=files
   for(const [file,h] of Object.entries(files))objects[h]??=fs.readFileSync(join(dir,file)).toString('base64')
  }
 }
 write(archive,{trees,objects})
 console.log('Saved',Object.keys(objects).length,'distinct objects')
}
export function unpack(restore=false){
 const {trees,objects}=read(archive)
 for(const [h,encoded] of Object.entries(objects))assert.equal(sha(Buffer.from(encoded,'base64')),h)
 for(const t of tasks)for(const side of sides){
  const dir=pathFor(t,side),files=trees[t][side]
  if(restore&&fs.existsSync(dir)){assert.deepEqual(hashes(dir),files);continue}
  for(const [file,h] of Object.entries(files)){
   assert(!file.startsWith('/')&&!file.includes('\\')&&file.split('/').every(k=>k&&k!=='.'&&k!=='..')&&Object.hasOwn(objects,h))
   if(restore){
    const p=join(dir,file)
    fs.mkdirSync(dirname(p),{recursive:true})
    fs.writeFileSync(p,Buffer.from(objects[h],'base64'),{flag:'wx'})
   }
  }
 }
 return trees
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.argv[2]==='pack')pack()
 else if(process.argv[2]==='unpack')unpack(true)
 else throw Error('use pack or unpack')
}
