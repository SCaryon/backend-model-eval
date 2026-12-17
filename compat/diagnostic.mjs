import assert from 'node:assert/strict'
export const variants=['control','stable','price','conflict','pending','key','reversal','extension','legacy','invalid']
export const currentVariants=[...variants,'ledger']
export function parseWitness(log) {
 const lines=[...log.matchAll(/^REVIEW_WITNESS (.+)$/gm)]
 if(lines.length!==1)return null
 let v
 try{v=JSON.parse(lines[0][1])}catch{return null}
 const fields=['Calls','Repeated','AcrossHandlers','SameHandler','NativeKeyChanges','Unsupported','Applied']
 return fields.every(k=>Number.isSafeInteger(v?.[k]) && v[k]>=0) && v.Repeated===v.AcrossHandlers+v.SameHandler ? v : null
}
export function diagnose(p,score){
 const control=p.tests.control
 if(!score.rows || !control?.every(r=>r.witness?.Applied===0))return {reason:score.reason||'对照记录不完整'}
 // Only repeated calls are changed. An exact-key assertion can itself be contractual.
 const stable=p.tests.stable?.length===3 && p.tests.stable.every(r=>r.passed && (p.protocol===3||r.witness?.Applied===0))
 for(const row of score.rows){
  const runs=p.tests[row.key]
  assert.equal(runs.length,3)
  const key=['key','stable','ledger'].includes(row.key)
  const invalid=runs.some(r=>!r.witness||r.abnormal||(key&&(r.witness.Unsupported||r.witness.NativeKeyChanges))||
    (row.key==='ledger'&&r.witness.Applied>r.witness.Repeated))
  const applied=runs.map(r=>r.witness?.Applied??null)
  const seen=applied.every(n=>n>0)
  const inactive=applied.every(n=>n===0)
  const inconsistent=invalid||row.inconsistent||(!seen&&!inactive)||(!seen&&row.detected)
  row.applied=applied
  row.inconsistent=inconsistent
  row.detected=!!(row.detected && !inconsistent && seen)
  row.state=inconsistent?'review':row.detected?'detected':inactive?'not-exercised':'missed'
  if(!row.detected){row.test=null;row.assertion=null}
 }
 const hits=rows=>rows.filter(r=>r.detected).length
 if(p.protocol===3){
  score.contractChecks=score.rows.filter(r=>r.key==='key'||r.key==='stable')
  score.rows=score.rows.filter(r=>r.key!=='key'&&r.key!=='stable')
 }
 return {...score,stableRename:stable,count:hits(score.rows),core:hits(score.rows.slice(0,5)),extra:hits(score.rows.slice(5)),
  uncertain:score.rows.filter(r=>r.inconsistent).length}
}
