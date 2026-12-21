// This entry point never launches models. All requests to develop are explicit.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {join,resolve}from 'node:path'
import {contract}from './runner/contract.mjs'
import {capture}from './runner/collect.mjs'
import {grade}from './runner/judge.mjs'
import {init}from './runner/plan.mjs'
import {version,hashes,read,write}from './runner/lib.mjs'
const [mode,...args]=process.argv.slice(2)
if(mode==='freeze'){
 const path=resolve(args[0])
 const p=init(path)
 console.log(version,p.engine,p.jobs.length,'slots frozen')
}else if(mode==='manifest'){
 const path=resolve(args[0])
 const packages=read(join(path,'packages.json'))
 const f=join(path,'contract.json')
 write(f,{version,packages,starter:hashes(join(path,'starter'))})
 console.log('verified packages',Object.keys(contract(path).packages))
}else if(mode==='grade'||mode==='verify'){
 const [input,work,out]=args.map(x=>resolve(x))
 const c=contract(input),dest=join(out,'patch')
 if(mode==='grade'){
  assert(![input,work].some(p=>out===p||out.startsWith(p+'/')),'keep result directory separate')
  fs.mkdirSync(out)
  capture(work,c,dest)
 }
 const r=grade(c,dest,join(out,'evidence.json.gz'),'ready',mode==='verify')
 if(mode==='grade')write(join(out,'verdict.json'),r)
 else assert.deepEqual(r,read(join(out,'verdict.json')))
 console.log(JSON.stringify(r,null,2))
 if(mode==='grade'&&!r.delivered)process.exitCode=1
}else throw Error('Use manifest <task> | freeze <batch> | grade <task> <work> <out> | verify <task> <work> <out>')
