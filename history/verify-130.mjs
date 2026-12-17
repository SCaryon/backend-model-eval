// Verify the historical byte stream before using the original offline entry point.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join,dirname,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {read,hash,sha} from '../field/lib.mjs'

const manifest='reports/field-130/sha256.txt'
const designated=/^(?:runs\/field-130\/evaluations\/|runs\/field-diagnostics\/[^/]+\/.*\.gz$|reports\/field-130\/(index\.html|summary\.json)$)/
const base='https://github.com/SCaryon/backend-model-eval/releases/tag/v1.3.0'
export function legacy(mode='check',args=[]){
 assert(['inventory','check','diagnostic','inspect','full'].includes(mode))
 assert.equal(hash(manifest),'df396d224a0b826105cfc033e2a7015f09b0985f2f711e52c6d5470d91458e33')
 const editions=read('history/v1.3.0-sources.json.gz')
 const entries=fs.readFileSync(manifest,'utf8').trimEnd().split('\n').map(line=>[line.slice(66),line.slice(0,64)])
 const material=entries.filter(([name])=>designated.test(name))
 const present=material.filter(([name])=>fs.existsSync(name)).length
 assert.equal(entries.length,7502)
 assert.equal(material.length,2485)
 assert(present===0||present===material.length,'v1.3.0 evidence incomplete: '+present+'/2485')
 const local=entries.filter(([name])=>present||!designated.test(name))
 for(const [name,digest] of local){
  const stat=fs.lstatSync(name)
  assert(stat.isFile()&&stat.nlink===1,name)
  assert.equal(Object.hasOwn(editions,name)?sha(editions[name]):hash(name),digest,name)
 }
 assert.equal(Object.keys(editions).length,9)
 const run=(cmd,argv,cwd)=>execFileSync(cmd,argv,{cwd,stdio:'inherit'})
 if(!present){
  assert(!['full','inspect'].includes(mode),'需要 v1.3.0 完整 ZIP。请在解压后的项目内执行。'+base)
  if(mode==='check'){
   run(process.execPath,['field/plan.mjs','check'])
   run(process.execPath,['--test','--test-reporter=spec','field/field.test.mjs','field/report/report.test.mjs','field/diagnostic/spec.test.mjs'])
  }
  console.log('v1.3.0 轻量校验通过。已核对 '+local.length+' 个历史文件摘要，包含旧入口的封存副本。未复算 2,485 份外置记录与报告。完整 ZIP 内运行 bash field/local.sh check。'+base)
  return
 }
 if(mode==='inventory'){console.log('v1.3.0 · 7,502 个原文件 SHA-256 一致');return}
 // Restore exactly the original verified tree. Never use the old, broken run.mjs check action.
 const temp=fs.mkdtempSync(join(tmpdir(),'original-130-'))
 try{
  for(const [name,digest] of [...entries,[manifest,hash(manifest)]]){
   const to=join(temp,name)
   fs.mkdirSync(dirname(to),{recursive:true})
   if(Object.hasOwn(editions,name))fs.writeFileSync(to,editions[name],{flag:'wx'})
   else fs.copyFileSync(name,to,fs.constants.COPYFILE_EXCL)
   assert.equal(hash(to),digest,name)
  }
  if(mode==='diagnostic')run(process.execPath,['field/check-diagnostic.mjs'],temp)
  else if(mode==='inspect')run(process.execPath,['field/inspect.mjs',...args],temp)
  else run('bash',['field/local.sh','check'],temp)
 }finally{fs.rmSync(temp,{recursive:true,force:true})}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))legacy(process.argv[2],process.argv.slice(3))
