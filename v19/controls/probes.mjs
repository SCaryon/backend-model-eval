import fs from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {pathFor,packages} from '../catalog.mjs'
// Transform only the merged reference, never a contestant. The alternate
// expressions exercise equivalent behavior, not independent full solutions.
export const alternatives={
 im3:['read_drawing.go','currentMaxSeq - hasReadSeq','max(int64(0),currentMaxSeq - hasReadSeq)','currentMaxSeq - hasReadSeq + 1'],
 im4:['history.go','list.window < list.nowFunc().Sub(wouldDiscard)','wouldDiscard.Before(list.nowFunc().Add(-list.window))','list.window <= list.nowFunc().Sub(wouldDiscard)'],
 ord3:['transactions.go','events = append(events, s.endLocked(r, ReservationFailed))','dropped := s.endLocked(r, ReservationFailed); events = append(events, dropped)','events = append(events, s.endLocked(r, ReservationConsumed))'],
 ord4:['reservations.go','s.ended = s.ended[len(s.ended)-endedKeep:]','s.ended = append([]Reservation(nil),s.ended[len(s.ended)-endedKeep:]...)','s.ended = s.ended[len(s.ended)-endedKeep-1:]'],
 exp3:['pagination.go','seen == p.cursor.Skip','seen >= p.cursor.Skip','seen == 0'],
 exp4:['backup_export.go','const contactPageSize = 100','const contactPageSize = 67','const contactPageSize = 101']
}
export function changes(task,kind){
 if(kind==='before'||kind==='after')return {}
 const [file,from,good,bad]=alternatives[task]
 return Object.fromEntries(packages(task).map(dir=>{
  const p=join(dir,file),s=fs.readFileSync(join(pathFor(task,'after'),p),'utf8')
  assert.equal(s.split(from).length,2)
  return [p,s.replace(from,kind==='variant'?good:bad)]
 }))
}
export const expected={
 im3:['Receipt','Rejected'],im4:['Window','Boundary','Readers'],ord3:['Occupation'],
 ord4:['Offline'],exp3:['Preview','OldPage'],exp4:['Backup','Close']
}
export const tests=(r,tag)=>Array.from(r.stdout.matchAll(new RegExp('^--- '+tag+': (Test[^\\s/]+) ','gm')),m=>m[1])
export function checkRun(x,full){
 assert(!x.image.error&&x.image.id,'compilation failed')
 const rounds=full?[1,2,3,4]:[1]
 assert.deepEqual(x.results.map(r=>[r.folder,r.round,r.race]),packages(x.task).flatMap(f=>rounds.map(n=>[f,n,n===4])))
 return x.results.every(r=>r.code===0&&!r.oom&&!r.timeout&&!r.stderr.includes('DATA RACE')&&/^PASS$/m.test(r.stdout)&&!tests(r,'FAIL').length&&(!x.exam||expected[x.task].every(k=>tests(r,'PASS').includes('TestV19'+k))))
}
export function checked(t,record){
 assert.deepEqual(Object.keys(record),['before','after','variant','mutant'])
 for(const [kind,x] of Object.entries(record)){
  assert(x.task===t&&x.exam&&x.side===(kind==='before'?'before':'after'))
  const ok=['after','variant'].includes(kind)
  assert.equal(checkRun(x,kind==='after'),ok,t+kind)
  if(!ok)for(const r of x.results){
   assert.equal(r.code,1)
   const fail=tests(r,'FAIL')
   assert(fail.length&&fail.every(n=>n.startsWith('TestV19')),t+kind+JSON.stringify(fail))
  }
 }
}
