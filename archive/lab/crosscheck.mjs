// Independent read of raw output. Does not call the primary verdict parser.
import assert from 'node:assert/strict'
import {read,at,root,txt,series} from './common.mjs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
const equal=assert.deepEqual
function witness(id,v,n){
 const r=at(id,'probe-'+v+'-'+n)
 const lines=r.stdout.split(/\r?\n/)
 const evidence=lines.filter(x=>x.startsWith('OBSERVED_VARIANT '))
 assert.equal(evidence.length,1)
 const [label,k,h]=evidence[0].split(' ')
 assert.equal(k,v)
 assert(!r.oom&&!r.error&&r.removed)
 assert(!/^panic:|^fatal error:/m.test(r.stderr))
 assert.match(h,/^\d+$/)
 assert([0,1].includes(r.exit))
 const failed=lines.filter(x=>x.trim().startsWith('--- FAIL: ')).map(x=>x.trim().split(' ')[2])
 assert.equal(r.exit===0,!failed.length)
 return {failed,hits:Number(h),lines}
}
export function rawAudit(){
 const original=read(root+'/pilot.json').rows
 const more=read(root+'/followup.json').rows
 const labels={caught:0,untouched:0,missed:0,review:0}
 let first=0,corrected=0,cursors=[0,0],observations=0
 for(const [i,r] of original.entries()){
  const sub=r.job.id,follow='y-'+sub
  const extra=more[i]
  assert.equal(extra.id,follow)
  for(const [key,j] of [['classic',0],['modern',1]]){
   const seen=[]
   for(const channel of ['main-1','main-2','main-3','race']){
    const a=at(follow,channel)
    assert.equal(a.exit,0)
    assert(!a.stderr.includes('WARNING: DATA RACE'))
    const chunk=JSON.parse(a.stdout).filter(row=>row.ID.startsWith(key+'-'))
    equal(chunk.map(t=>t.ID),['001','002','003','004','005'].map(s=>key+'-'+s))
    const [init,post,valid,invalid,again]=chunk
    assert.deepEqual([init.Error,post.Error,valid.Error,again.Error],['','','',''])
    assert.equal(valid.Data.Rows[0].Card.Key,'b')
    equal(valid.Data,again.Data)
    if(invalid.Error)assert.equal(invalid.Error,'cursor')
    else assert.equal(invalid.Data.Rows[0].Card.Key,'b')
    seen.push(invalid.Error==='cursor')
   }
   assert.equal(new Set(seen).size,1)
   cursors[j]+=Number(seen[0])
   assert.equal(seen[0],!extra.score.recurring.includes(key+'-004'))
  }
  for(const channel of ['main-1','main-2','main-3','race']){
   const raw=at(sub,channel)
   assert.equal(raw.exit,0)
   assert(!raw.stderr.includes('WARNING: DATA RACE'))
   const out=JSON.parse(raw.stdout)
   assert.equal(out.length,823)
   if(channel!=='race')observations+=out.reduce((a,x)=>a+(Array.isArray(x.Data)?x.Data.length:1),0)
  }
  for(const [id,quality] of [[sub,r.score.quality],[follow,extra.score.quality]]){
   const initial=id===sub
   const ctrl=series.map(n=>witness(id,'control',n))
   assert(ctrl.every(c=>c.hits===0))
   const invalid=ctrl.some(c=>c.failed.length)
   if(invalid){
    assert.equal(id,'astra63-low-desk-2')
    for(const c of ctrl){
     equal(c.failed,['TestInvalidContinuation'])
     const values=c.lines.filter(s=>s.includes('handoff_test.go:210:')).map(s=>{
      const token=s.trim().split(/\s+/)[1]
      return JSON.parse(Buffer.from(token.slice(3),'base64url').toString())
     })
     equal(values,[['market',null,'','0','1','1'],{View:{Room:'market'},End:1,After:{Rev:1,Pos:1}}])
    }
   }
   for(const v of quality.rows){
    const raw=series.map(n=>witness(id,v.variant,n))
    equal(raw.map(x=>x.hits),v.hits)
    let state
    if(invalid)state='control'
    else if(raw.every(w=>w.failed.length&&w.hits>0)){
     const [file,line]=v.line.split(':')
     assert(txt(root+'/submissions/'+sub+'/files/'+file+'.txt').split('\n')[Number(line)-1]?.trim())
     for(const x of raw){
      assert(x.failed.includes(v.test))
      assert(x.lines.some(s=>s.trim().startsWith(v.line+':')))
     }
     assert(ctrl.every(x=>!x.lines.some(s=>s.trim().startsWith(v.line+':'))))
     state='caught'
    }else if(raw.every(w=>!w.failed.length&&w.hits>0))state='missed'
    else if(raw.every(w=>!w.failed.length&&w.hits===0))state='untouched'
    else state='review'
    assert.equal(v.state,state,id+' '+v.variant)
    if(initial)first+=Number(state==='caught')
    else if(r.score.quality.rows.some(s=>s.variant===v.variant))corrected+=Number(state==='caught')
    else labels[state]++
   }
  }
 }
 const stats={first,corrected,cursors,observations,labels}
 equal(stats,{first:66,corrected:72,cursors:[6,3],observations:40788,labels:{caught:101,untouched:41,missed:1,review:1}})
 return stats
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(rawAudit())
