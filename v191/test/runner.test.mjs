import {test}from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join,dirname} from 'node:path'
import {tmpdir}from 'node:os'
import {execFileSync}from 'node:child_process'
import {capture,inspectFiles,maxBytes}from'../runner/collect.mjs'
import {hashes,sha,digest,sorted,version,goBin}from'../runner/lib.mjs'
import {submission,attempt,decide,specId}from'../runner/judge.mjs'
import {buildOutcome}from'../runner/box.mjs'
import {event,initial}from'../runner/metadata.mjs'
import {assignments,profiles}from'../runner/plan.mjs'
function fixture(t){
 const root=fs.mkdtempSync(join(tmpdir(),'go191-test-')),dir=join(root,'work'),saved=join(root,'receipt')
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const put=(p,data)=>{const f=join(dir,p);fs.mkdirSync(dirname(f),{recursive:true});fs.writeFileSync(f,data)}
 put('go.mod','module demo.local/service\n\ngo 1.24.0\n')
 put('app/a.go','package app\nconst N=0\n')
 put('app/original_test.go','package app\nimport "testing"\nfunc TestExisting(t *testing.T){}\n')
 put('assets/unchanged',Buffer.alloc(maxBytes+5))
 const spec={dir,starter:hashes(dir),packages:{app:{required:['TestV19Probe'],history:['TestExisting'],hidden:'probe'}}}
 put('app/a.go','package app\nconst N=1\n')
 put('app/change_test.go','package app\nimport "testing"\nfunc TestN(t *testing.T){if N!=1 { t.Fatal(N) }}\n')
 return {dir,put,spec,root,saved,scan:()=>inspectFiles(dir,spec).receipt}
}
test('an actual Go binary over 1 MiB is excluded without requiring a second file',t=>{
 const f=fixture(t)
 const out=join(f.dir,'app.test')
 execFileSync(goBin(),['test','-c','-o',out,'./app'],{cwd:f.dir,env:{...process.env,GOENV:'off',GOTOOLCHAIN:'local',GOWORK:'off',GOPROXY:'off',GOSUMDB:'off',CGO_ENABLED:'0'}})
 assert(fs.statSync(out).size>maxBytes)
 const m=capture(f.dir,f.spec,f.saved)
 assert.deepEqual(m.problems,[])
 assert.deepEqual(m.artifacts.counts,{'go-test-binary':1})
 assert(!m.clean)
 fs.unlinkSync(out)
 const x=submission(f.saved,f.spec)
 assert.deepEqual(x.m,m)
 assert.deepEqual(Object.keys(x.changes),['app/a.go','app/change_test.go'])
})
test('caches count separately from source, test logs and unknown files',t=>{
 const f=fixture(t),log='--- FAIL: TestN (0.1s)\nFAIL\n'
 f.put('.verify/cache/README','This directory holds cached build artifacts from the Go build system.\n')
 f.put('.verify/cache/aa/'+'a'.repeat(64)+'-d',Buffer.alloc(maxBytes+50))
 f.put('.baseline',log)
 assert.deepEqual(f.scan().artifacts.counts,{'go-test-log':1,'go-cache':2})
 assert.deepEqual(f.scan().problems,[])
 f.put('.verify/cache/some.go',log)
 f.put('.verify/cache/file.test',Buffer.alloc(maxBytes+1))
 const x=f.scan()
 assert.equal(x.blocked.length,2)
 assert(x.problems.includes('protected-file'))
})
test('deleted originals, protected files and source size restrictions still block',t=>{
 const f=fixture(t)
 f.put('app/original_test.go','--- FAIL: TestX (0.0s)\nFAIL\n')
 f.put('app/huge.go',Buffer.alloc(maxBytes+4))
 fs.unlinkSync(join(f.dir,'go.mod'))
 assert.deepEqual(f.scan().problems.sort(),['missing-file','oversize','protected-file'])
})
test('links are rejected without losing the valid patch inventory',t=>{
 const f=fixture(t)
 fs.symlinkSync('go.mod',join(f.dir,'alias'))
 const x=f.scan()
 assert.deepEqual(x.problems,['invalid-tree'])
 assert.equal(Object.keys(x.frozen).length,2)
})
test('receipt digests are verified even after the work directory disappears',t=>{
 const f=fixture(t)
 capture(f.dir,f.spec,f.saved)
 fs.writeFileSync(join(f.saved,'files/app/a.go.txt'),'modified')
 assert.throws(()=>submission(f.saved,f.spec))
})
test('compiler failures are diagnostic, ambiguous BuildKit and resource failures stop the run',()=>{
 const r=stderr=>buildOutcome({status:1,stdout:'',stderr})
 for(const s of ['missing method M','undefined: C','invalid operation','redeclared in this block']){
  assert(r('#8 0.34 app/test.go:5:8: '+s+'\n#8 0.34 FIELD_GO_COMPILATION_FAILED\n').error.includes(s))
 }
 assert.throws(()=>r('failed to solve: exit code: 1'))
 assert.throws(()=>r('app/a.go:4: fatal\nFIELD_GO_COMPILATION_FAILED\nno space left on device'))
})
test('only verified infra and reroutes are missing, ordinary failures are not exempted',()=>{
 const meta={...initial('x'),code:1}
 assert.equal(attempt(meta),'incomplete')
 assert.equal(attempt({...meta,failures:['quota']}),'infrastructure')
 assert.equal(attempt({...meta,observed:['y']}),'rerouted')
 assert.equal(attempt({...meta,timedOut:true,failures:['auth']}),'timeout')
})
test('terminal failure supersedes completion and unreported is distinct from matched',()=>{
 const m=initial('abc')
 event({type:'turn.completed',usage:{input_tokens:4}},m,1)
 event({type:'turn.completed',usage:{input_tokens:5}},m,2)
 assert.equal(m.usage.input_tokens,9)
 assert.equal(m.identity,'unreported')
 event({event:'init',init:{model:'abc'}},m,3)
 assert.equal(m.identity,'matched')
 event({event:'result',result:{status:'SUCCESS',usage:{input_tokens:10}}},m,4)
 assert.equal(m.usage.input_tokens,10)
 event({type:'turn.failed',error:{message:'quota exhausted'}},m,5)
 assert.equal(m.completed,false)
 assert.deepEqual(m.failures,['quota'])
})
test('only 15 single Gemini profiles and one independent slot per task',()=>{
 const ids=['neon','carbon','helium','hydrogen'].flatMap(k=>['low','medium','high','xhigh'].slice(0,k==='carbon'?3:4).map(e=>'gemini-4-'+k+'-'+e))
 const p=profiles([...ids,'gemini-pro-orchestrator','claude-other-high'].join('\n'))
 assert.equal(p.length,15)
 const jobs=assignments(['a','b','c','d','e','f'],p)
 assert.equal(jobs.length,90)
 assert.equal(new Set(jobs.map(x=>x.id)).size,90)
 assert.throws(()=>profiles(ids.slice(1).join('\n')))
})
test('each target package must run a stable new test and artifact counts never override business failure',()=>{
 const pk={required:['TestV19Probe'],history:['TestLegacy'],hidden:'x'}
 const spec={starter:{},packages:{p:pk,q:pk}}
 const sub={m:{clean:false,problems:[],artifacts:{counts:{'go-cache':23}}},changes:{}}
 const record={version,contract:specId(spec),receipt:digest(sub.m),status:'ready'}
 for(const track of ['exam','self','backtest']){
  const exam=track==='exam'
  const tree=digest(exam?{'p/v19_private_test.go':sha('x'),'q/v19_private_test.go':sha('x')}:{})
  const results=['p','q'].flatMap(folder=>(track==='backtest'?[1]:[1,2,3,4]).map(round=>({
   folder,round,race:round===4,code:0,stderr:'',stdout:'--- PASS: TestLegacy (0s)\n--- PASS: '+(exam?'TestV19Probe':'TestNew')+' (0s)\nPASS\n'
  })))
  record[track]={track,tree,results,image:{id:'sha256:'+'a'.repeat(64)}}
 }
 assert.equal(decide(spec,sub,record).delivered,true)
 record.self.results.at(-1).stdout='--- PASS: TestLegacy (0s)\nPASS\n'
 assert(decide(spec,sub,record).issues.includes('no-stable-test/q'))
 record.exam.results[0].code=1
 assert(decide(spec,sub,record).issues.includes('exam-failed'))
})
test('goBin resolves GO_BIN first and falls back to PATH or HOME/sdk toolchains',t=>{
 const root=fs.mkdtempSync(join(tmpdir(),'go191-bin-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const sdkBin=join(root,'sdk','go1.24.3','bin','go')
 fs.mkdirSync(dirname(sdkBin),{recursive:true})
 fs.writeFileSync(sdkBin,'#!/bin/sh\n',{mode:0o755})
 assert.equal(goBin({GO_BIN:'/custom/go',PATH:'',HOME:root}),'/custom/go')
 // Installed system Go binaries would otherwise mask the synthetic SDK.
 const access=fs.accessSync
 t.mock.method(fs,'accessSync',(file,mode)=>{
  if(!file.startsWith(root+'/'))throw new Error('absent in fixture')
  return access(file,mode)
 })
 assert.equal(goBin({PATH:'',HOME:root}),sdkBin)
 const pathDir=join(root,'bin'),pathBin=join(pathDir,'go')
 fs.mkdirSync(pathDir,{recursive:true})
 fs.writeFileSync(pathBin,'#!/bin/sh\n',{mode:0o755})
 assert.equal(goBin({PATH:pathDir,HOME:root}),pathBin)
})
