// Synthetic offline example. All commands use the same ingestion and verification path as a batch.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {dirname,join}from'node:path'
import {tmpdir}from'node:os'
import {spawnSync}from'node:child_process'
import {read,write,source}from'../runner/lib.mjs'
const root=fs.mkdtempSync(join(tmpdir(),'go-bugfix-'))
const task=join(root,'input')
const put=(p,data)=>{fs.mkdirSync(dirname(p),{recursive:true});fs.writeFileSync(p,data)}
function cli(code,...args){
 const r=spawnSync(process.execPath,[join(source,'cli.mjs'),...args],{encoding:'utf8'})
 assert.equal(r.status,code,(r.stdout+r.stderr).slice(-1200))
}
put(join(task,'starter/go.mod'),'module sample.local/queue\n\ngo 1.24.0\n')
put(join(task,'starter/queue/jobs.go'),'package queue\nfunc Pending(n,done int)int{return n-done}\n')
put(join(task,'starter/queue/old_test.go'),'package queue\nimport "testing"\nfunc TestOld(t *testing.T){if Pending(5,2)!=3{t.Fatal()}}\n')
put(join(task,'hidden/queue/checks.go.txt'),'package queue\nimport "testing"\nfunc TestV19Count(t *testing.T){if Pending(3,6)!=0{t.Error("negative count")}}\n')
write(join(task,'packages.json'),{queue:{history:['TestOld'],required:['TestV19Count']}})
cli(0,'manifest',task)
function run(name,src,self,issue=null){
 const wd=join(root,name),out=join(root,name+'-result')
 fs.cpSync(join(task,'starter'),wd,{recursive:true})
 put(join(wd,'queue/jobs.go'),'package queue\n'+src+'\n')
 put(join(wd,'queue/more_test.go'),'package queue\nimport "testing"\nfunc TestNew(t *testing.T){'+self+'}\n')
 put(join(wd,'.verify/test.log'),'--- PASS: TestNew (0.00s)\nPASS\n')
 cli(issue?1:0,'grade',task,wd,out)
 cli(0,'verify',task,wd,out)
 const r=read(join(out,'verdict.json'))
 assert(!r.clean&&r.artifacts['go-test-log']===1)
 if(issue)assert(r.issues.includes(issue))
 console.log(name,'delivered',r.delivered,'issues',r.issues,'transplant',r.regression)
 return r
}
try{
 const fixed='func Pending(n,done int)int{return max(0,n-done)}'
 const test='if Pending(1,2)!=0{t.Fatal()}'
 assert.equal(run('pass',fixed,test).regression,'reproduced')
 run('wrong','func Pending(n,done int)int{return n - done}','_ = t','business/TestV19Count')
 run('compile','func Pending(n,done int)int{return notDefined}',test,'exam-compile')
 run('self',fixed,'missingHelper(t)','self-compile')
 assert.equal(run('incompatible','const zero=0\n'+fixed,'if Pending(1,2)!=zero{t.Fatal()}').regression,'incompatible')
 console.log('5/5 offline fixtures passed')
}finally{fs.rmSync(root,{recursive:true,force:true})}
