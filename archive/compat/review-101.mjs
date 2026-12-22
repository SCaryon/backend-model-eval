// Invoke from the project root. Reads only local records and prints the comparison.
import {historicalHash} from './archive.mjs'
import assert from 'node:assert/strict'
import { read, hash, digest } from './catalog.mjs'
import { probeScore, probeNames } from './audit.mjs'
import { eligibleModels } from './site/choice.mjs'

const root = 'runs/review-101/'
const archive = 'reports/effort-101/summary.json'
const report = read(archive)
const {models} = report
const tested = models.filter(m => m.source['service_test.go'])
const keys = Object.keys(probeNames)
const allIDs = new Set()
const count = (rows, test) => rows.filter(test).length
const pass = x => x.status === 'pass'
function sample(r) {
  const lines = r.output.split('\n')
  const parse = re => lines.map(line => line.match(re)?.[1]).filter(Boolean)
  return {...r, passed: r.exit === 0 && !r.abnormal && /^\s*--- PASS:/m.test(r.output),
    failures: parse(/^\s*--- FAIL: (\S+)/), assertions: parse(/^\s*(service_test\.go:\d+):/)}
}

function verify(name, modes) {
  const dir = root + 'data/' + name + '/'
  const meta = read(dir + 'protocol.json'), index = read(dir + 'index.json')
  assert.equal(index.protocol, hash(dir + 'protocol.json'))
  assert.equal(meta.snapshot, 'd9b7eeadb423eb172359507b24f22c8796534bb5')
  assert.equal(meta.archive, hash(archive))
  assert.equal(meta.runner, hash(root + 'code/run.mjs'))
  assert.equal(meta.base, historicalHash('compat/probe.go.txt'))
  assert.equal(meta.probe, hash(dir + 'adapter.go.txt'))
  if (meta.witness) assert.equal(meta.witness, hash(root + 'code/witness_test.go.txt'))
  assert.equal(meta.repeats, 3)
  assert.deepEqual([...meta.modes].sort(), [...modes].sort())
  assert.deepEqual(index.records.map(r => r.model), meta.ids)
  assert.deepEqual([...meta.ids].sort(), tested.map(m => m.id).sort())
  const result = new Map()
  for (const {model, digest: expected} of index.records) {
    const path = dir + model + '.json'
    assert.equal(hash(path), expected)
    const record = read(path), m = tested.find(m => m.id === model)
    assert.equal(record.id, model)
    assert.equal(record.batch, m.batch)
    assert.deepEqual(record.frozen, m.source)
    const dir0 = 'runs/' + m.batch + '/' + model + '/'
    for (const [file,sha] of Object.entries(m.source)) assert.equal(hash(dir0+file+'.txt'), sha)
    const original = read(dir0 + 'probes.json')
    assert.deepEqual(probeScore(original), m.probes)
    if (record.images.A) {
      assert.equal(record.images.A.binary, original.sha256)
      if (record.images.A.archived) assert.equal(record.images.A.image, original.image)
    }
    assert.equal(record.runs.length, modes.length * 3)
    const tests = Object.fromEntries(modes.map(mode => [mode, []]))
    for (const r of record.runs) {
      const [group, variant] = r.name.split('/')
      assert.equal(r.variant, variant)
      assert.equal(r.image, record.images[group].image)
      assert.equal(record.images[group].adapter, group === 'A' ? meta.base : meta.probe)
      assert.equal(digest(r.output), r.digest)
      assert(!r.abnormal && r.signal === null && [0,1].includes(r.exit) && r.removed)
      assert(!allIDs.has(r.testId))
      allIDs.add(r.testId)
      const entry = sample(r)
      if (group === 'C') {
        const witness = [...r.output.matchAll(/^REVIEW_WITNESS (.+)$/gm)]
        assert.equal(witness.length, 1)
        entry.stats = JSON.parse(witness[0][1])
        assert.equal(entry.stats.Unsupported, 0)
        assert.equal(entry.stats.NativeKeyChanges, 0)
      }
      tests[r.name].push(entry)
    }
    for (const entries of Object.values(tests)) assert.deepEqual(entries.map(e => e.repeat), [1,2,3])
    result.set(model, tests)
  }
  console.log(name, meta.ids.length, 'submissions,', modes.length * 3 * meta.ids.length, 'runs verified')
  return result
}

const ab = verify('matched-1', ['A/control','B/control','A/key','B/key'])
const c = verify('scoped-1', ['control','stable',...keys].map(k => 'C/'+k))
const clean = runs => runs.every(x => x.passed)
const testKey = (tests, group) => probeScore({tests: {
  control: tests[group+'/control'], key: tests[group+'/key']
}}).rows?.find(r => r.key === 'key')
const results = tested.map(m => {
  const pair = ab.get(m.id), scoped = c.get(m.id)
  const A = testKey(pair,'A'), B = testKey(pair,'B')
  const paired = Boolean(A && B)
  assert(clean(scoped['C/control']) && clean(scoped['C/stable']))
  const score = probeScore({tests:Object.fromEntries(['control',...keys].map(k => [k, scoped['C/'+k]]))})
  assert.equal(score.uncertain, 0)
  const key = score.rows.find(r => r.key === 'key')
  if (paired) {
    assert.equal(A.detected, m.probes.rows.find(x => x.key==='key').detected)
    assert.equal(B.detected, key.detected)
  }
  const changes = score.rows.filter(r => r.detected !== m.probes.rows.find(x => x.key===r.key).detected)
  const uncovered = [], missed = []
  for (const row of score.rows) {
    const runs = scoped['C/'+row.key]
    if (runs.every(r => r.stats.Applied === 0)) {
      assert(!row.detected)
      uncovered.push(row.key)
    } else {
      assert(runs.every(r => r.stats.Applied > 0))
      if (!row.detected) missed.push(row.key)
    }
  }
  if (changes.length) {
    assert.deepEqual(changes.map(r=>r.key), ['key'])
    assert(paired && !A.detected && B.detected && key.detected)
    assert(clean(pair['A/key']))
    for (const mode of ['control','stable','key']) {
      assert(scoped['C/'+mode].every(r => r.stats.AcrossHandlers > 0 && r.stats.SameHandler === 0))
    }
    assert(scoped['C/key'].every(r => r.stats.Applied === r.stats.AcrossHandlers))
    assert.equal(B.assertion, key.assertion)
    assert.equal(B.test, key.test)
  }
  return {id:m.id, paired, old:m.probes.count, score:score.count, originalKey:A?.detected,
    revisedKey:key.detected, assertion:key.assertion, test:key.test, uncovered, missed}
})
console.log('independent execution IDs', allIDs.size)
assert.equal(allIDs.size,756)
const paired=results.filter(r=>r.paired)
assert.deepEqual([paired.length,count(paired,r=>r.originalKey),count(paired,r=>r.revisedKey)],[17,9,15])
const changed=Object.fromEntries(results.filter(r=>r.old!==r.score).map(r=>[r.id,[r.old,r.score,r.assertion]]))
assert.deepEqual(changed,{
 'astra62-max':[7,8,'service_test.go:335'],'astra62-ultra':[4,5,'service_test.go:154'],
 'astra63-high':[7,8,'service_test.go:230'],'astra63-xhigh':[6,7,'service_test.go:274'],
 'astra63-max':[7,8,'service_test.go:325'],'astra63-ultra':[7,8,'service_test.go:324']
})
const adjusted={...report,models:models.map(m=>{
  const entry=results.find(r=>r.id===m.id)
  return entry?{...m,probes:{...m.probes,count:entry.score}}:m
})}
const pick=(data,gate,hits)=>eligibleModels(data,{gate,hits,seconds:60,blocked:Infinity})
for(const [hits,original,rescored,late] of [[0,18,18,19],[7,13,14,15],[8,5,9,9]]){
  const groups=[pick(report,'strict',hits),pick(adjusted,'strict',hits),pick(adjusted,'retry',hits)]
  assert.deepEqual(groups.map(g=>g.length),[original,rescored,late])
  assert.equal(new Set(groups.map(g=>g[0].id)).size,1)
}
const low=models.find(m=>m.id==='carbon-low')
const retries=report.retries.records.find(r=>r.id===low.id).examples
assert.equal(retries.length,2)
for(const t of retries){
  assert.equal(low.cases['DEF04-'+t.fault].status,'fail')
  assert(pass(t)&&t.first.elapsedMS<=500&&t.immediate.elapsedMS<=500&&t.immediate.deltaCalls===0)
  assert.deepEqual([t.first.status,t.immediate.status,t.late.status,t.final.charges,t.final.receipts],[202,202,200,1,1])
  assert(t.late.startMS>=1400&&t.late.completeOrder)
}
console.log('Verified 6 amended scores and both separate v1.1.0 payment controls.')
