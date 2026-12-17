import { strict as assert } from 'node:assert'
import fs from 'node:fs'
import {join,relative} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {root,dest,plan,read} from './run.mjs'
import {hash,save} from './lab.mjs'
const report={batch:process.argv[2],revision:process.argv[3],seed:plan.seed,models:[]}
const keys=['chain','DEF01-limit','DEF01-overflow','DEF02-anonymous','DEF02-wrong','DEF03-conflict','DEF03-late','DEF04-before','DEF04-after','DEF05-before','DEF05-after','DEF06-dependency','DEF06-request','concurrency','restart','R03']
const same=JSON.parse(fs.readFileSync(join(root,'inputs.json')))
for(const [n,s] of Object.entries(same.files))assert.equal(hash(join('stage1/task',n)),s)
for(const model of plan.models){
 const dir=join(root,model),run=join(dest,model)
 const a=read(join(dir,'attempt.json')),b=read(join(dir,'build.json')),probes=read(join(run,'probes.json'))
 assert.equal(a.reroutes.length,0)
 assert.equal(a.effort,plan.effort)
 const M={id:model,model:'GPT-'+model.split('-')[1]+' Astra',cli:a.cli,effort:a.effort,configHash:a.configHash,source:a.frozen,startedAt:a.startedAt,elapsedMS:a.elapsedMS,usage:a.usage,sha256:b.sha256,checks:{},probe:{}}
 if(!probes.noTests){
  assert.deepEqual(probes.source,a.frozen)
  assert.equal(hash('stage1/probe.go.txt'),probes.adapter)
  assert.equal(probes.tests.control.passed,3)
  assert.equal(probes.tests.control.exit,0)
  for(const [k,p] of Object.entries(probes.tests))if(k!=='control'){
   M.probe[k]={detected:p.failed===3&&p.exit===1&&p.assertions.length>=3&&new Set(p.assertions).size===1,assertion:p.assertions[0]||'',passed:p.passed,failed:p.failed}
  }
 }
 for(const id of keys){
  const path=join(run,id)
  const r=read(join(path,'result.json'))
  assert.equal(r.model,model)
  assert.equal(r.image,b.image)
  assert.equal(r.id,id)
  assert.equal(r.driver,hash('stage1/lab.mjs'))
  assert.equal(r.orchestration,hash('stage1/run.mjs'))
  assert.equal(r.runner,hash('stage1/'+(id==='R03'?'r03':'verify')+'.mjs'))
  assert.equal(r.evidence,hash(join(path,'evidence.json')))
  assert.equal(r.database,hash(join(path,'store.sqlite')))
  const e=read(join(path,'evidence.json'))
  assert.equal(e.suppressed,0)
  assert.ok(!e.transportError)
  const db=new DatabaseSync(join(path,'store.sqlite'),{readOnly:true})
  const recordings=db.prepare('SELECT seq,kind,oid,value,at_us FROM effects ORDER BY seq').all()
  const rows=db.prepare('SELECT body FROM orders ORDER BY rowid').all().map(o=>JSON.parse(o.body))
  assert.equal(JSON.stringify(recordings),JSON.stringify(e.effects))
  assert.deepEqual(rows.map(({extra,address,...o})=>o),e.rows)
  db.close()
  if(r.status==='pass')assert.ok(r.checks.length&&r.checks.every(x=>x.pass))
  M.checks[id]={status:r.status,checks:r.checks,metrics:r.metrics,elapsed:r.elapsedMS,hash:r.evidence}
  if(id==='R03'){
   const orders=read(join(path,'orders.json'))
   const snapshot=read(join(path,'deadline.json'))
   const {recovery,cutoff}=snapshot
   assert.equal(cutoff-recovery,60000000)
   assert.ok(snapshot.observed>=cutoff)
   assert.ok(r.metrics.followUpMS>=120000)
   assert.deepEqual(e.effects.filter(x=>x.kind==='notify'&&x.at_us>=recovery&&x.at_us<=cutoff),snapshot.receipts)
   M.timeline=orders.map(x=>{
    const wallet=e.effects.filter(t=>t.kind==='debit'&&t.oid===x.id)
    const merch=e.effects.filter(t=>t.kind==='notify'&&t.oid===x.id)
    const persisted=rows.find(o=>o.id===x.id&&o.key===x.label)
    const paidOK=wallet.length===1&&wallet[0].value===String(x.cents)
    const delivered=merch.length===1&&merch[0].value===x.merchant
    if(r.status==='pass')assert.ok(paidOK&&delivered&&persisted?.paid&&persisted.notified&&persisted.cents===x.cents&&x.accepted)
    return {label:x.label,merchant:x.merchant,cents:x.cents,paid:wallet.length,receipts:merch.length,ledger:merch[0]?.seq,ms:delivered?(merch[0].at_us-recovery)/1000:null}
   })
   assert.equal(M.timeline.filter(x=>x.ms!==null&&x.ms>=0&&x.ms<=60000).length,r.metrics.timely)
   if(r.status==='pass')assert.equal(Math.max(...M.timeline.map(x=>x.ms)),r.metrics.lastMS)
  }
 }
 M.passed=Object.values(M.checks).filter(c=>c.status==='pass').length
 M.count=keys.length
 M.detected=Object.values(M.probe).filter(p=>p.detected).length
 M.defenses=keys.filter(k=>k.startsWith('DEF')&&M.checks[k].status==='pass').length
 M.partial=Object.values(M.checks).some(c=>c.status==='review')
 report.models.push(M)
 console.log(M.id,'cases',M.passed,'of',M.count,'defense variants',M.defenses,'detected',M.detected,'of',Object.keys(M.probe).length)
}
assert.deepEqual(...report.models.map(m=>m.timeline.map(o=>[o.label,o.merchant,o.cents])))
save(join(dest,'summary.json'),report)
if(fs.existsSync('stage1/template.html')){
 const html=fs.readFileSync('stage1/template.html','utf8').replace('/*DATA*/null',()=>JSON.stringify(report).replaceAll('<','\\u003c'))
 fs.writeFileSync(join(dest,'report.html'),html)
}
const paths=fs.readdirSync(root,{recursive:true}).map(f=>join(root,f)).filter(f=>fs.statSync(f).isFile()&&(!relative(root,f).includes('/')||plan.models.includes(relative(root,f).split('/')[0])||f.startsWith(dest+'/'))&&!f.endsWith('sha256.txt'))
const list=[...paths,...fs.readdirSync('stage1',{recursive:true}).map(f=>join('stage1',f)).filter(f=>fs.statSync(f).isFile())]
const hashes=list.sort().map(f=>hash(f)+'  '+relative(process.cwd(),f))
fs.writeFileSync(join(dest,'sha256.txt'),hashes.join('\n')+'\n')
console.log('Checked evidence and wrote',hashes.length,'hashes')
