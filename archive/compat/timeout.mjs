// No replacement of the frozen 25 s measurements. Report a separate 120 s check.
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {read,hash,digest} from './catalog.mjs'
import {auditProbeRecords,probeScore} from './audit.mjs'
export const extraSeconds=120
export function capped(r,native=false){
 // The primary runner retained only the last 4000 bytes of the unmodified test.
 // An exit 2 around 25 s qualifies it for a check, but isn't proof by itself.
 return !!(r?.abnormal&&r.exit===2&&r.elapsedMS>=25000&&
  (/panic: test timed out after 25s/.test(r.output)||native&&r.elapsedMS<28000))
}
export function timedOut(dir){
 const b=read(dir+'/build.json'),p=read(dir+'/probes.json')
 const modes=Object.entries(p.tests).filter(([,samples])=>samples.some(s=>capped(s))).map(([k])=>k)
 if(capped(b.tests,true))modes.unshift('original')
 return modes
}
export function verifySupplement(dir,preview){
 const modes=timedOut(dir)
 if(!modes.length){
  assert(!existsSync(dir+'/extended.json'))
  return
 }
 if(preview&&!existsSync(dir+'/extended.json'))return {modes,waiting:true}
 const r=read(dir+'/extended.json'),b=read(dir+'/build.json'),p=read(dir+'/probes.json')
 assert.deepEqual(r.modes,modes)
 assert.equal(r.limit,extraSeconds)
 assert.equal(r.script,hash('compat/extended.mjs'))
 assert.equal(r.rule,hash('compat/timeout.mjs'))
 assert.equal(r.build,hash(dir+'/build.json'))
 assert.equal(r.probes,hash(dir+'/probes.json'))
 assert.equal(r.model,b.model)
 assert.equal(r.original.image,b.tests.image)
 assert.equal(r.image,p.image)
 assert.equal(r.protocol,p.protocol)
 const samples=Object.values(r.tests).flat()
 const used=new Set([b.tests.name,...Object.values(p.tests).flat().map(x=>x.name)])
 for(const s of [r.original,...samples]){
  assert.match(s.name,/^delivery-extended-[0-9a-f-]{36}$/)
  assert(!used.has(s.name))
  used.add(s.name)
  assert(s.removed&&s.elapsedMS>0&&s.digest===digest(s.output))
  assert.equal(s.abnormal,/panic:|fatal error:|test timed out|test\.timeout|out of memory/i.test(s.output))
  assert.equal(s.passed,s.exit===0&&/^\s*--- PASS:/m.test(s.output)&&!s.abnormal)
 }
 assert.equal(auditProbeRecords(r).runs,30)
 return {modes,limit:r.limit,originalPassed:r.original.passed,elapsedMS:r.original.elapsedMS,
   probes:probeScore(r),runs:1+samples.length}
}
