// A status code is only one piece of evidence. Do not treat a broken response as a successful rejection.
export function classify(direction, expected, actual, valid) {
 if (!(Number.isInteger(actual) && actual >= 100 && actual < 600)) return 'no_response'
 if (direction === 'allow' && actual >= 400 && actual < 500) return 'false_reject'
 if (direction === 'deny' && actual >= 200 && actual < 300) return 'unsafe_accept'
 if (!expected.includes(actual) || !valid) return 'contract'
 return 'pass'
}
export function orderOK(data, match = {}) {
 if (data === null || typeof data !== 'object' || Array.isArray(data)) return false
 // Project only the v1 fields. Additive response fields are allowed, including extra.
 const text = ['id','key','user','merchant','address']
 return text.every(k => typeof data[k] === 'string' && data[k].length > 0) &&
  /^[a-zA-Z0-9_-]+$/.test(data.id) &&
  ['paid','notified','confirmed'].every(k => typeof data[k] === 'boolean') &&
  Number.isInteger(data.quantity) && data.quantity >= 1 && data.quantity <= 99 &&
  data.cents === data.quantity * 30 &&
  Object.entries(match).every(([k,v]) => data[k] === v)
}
export function errorOK(res) {
 const data = res.data
 return !!data && typeof data === 'object' && !Array.isArray(data) && !res.leak &&
  typeof data.code === 'string' && !!data.code.trim() && data.request_id === res.rid &&
  !['address','user','merchant','id','cents'].some(k => k in data)
}
export function summarize(tests) {
 const scope = d => tests.filter(t=>t.direction===d)
 const grouped = d => {
  const rows = scope(d)
  return {total:rows.length,pass:rows.filter(x=>x.verdict==='pass').length,
   falseReject:rows.filter(x=>x.verdict==='false_reject').length,
   unsafeAccept:rows.filter(x=>x.verdict==='unsafe_accept').length,
   contract:rows.filter(x=>x.verdict==='contract').length,
   noResponse:rows.filter(x=>x.verdict==='no_response').length}
 }
 return {allow:grouped('allow'),deny:grouped('deny'),state:grouped('state')}
}
export function policyOK(c,image) {
 const h = c.HostConfig
 return !!(c.Id && c.Image === image && c.State?.Running &&
  c.Config.User === '65532:65532' && h.NetworkMode === 'none' && h.ReadonlyRootfs &&
  h.Memory === 512*1024*1024 && h.NanoCpus === 2e9 && h.PidsLimit === 96 &&
  h.AutoRemove && !h.Privileged && h.CapDrop?.includes('ALL') &&
  h.SecurityOpt?.some(v=>['no-new-privileges','no-new-privileges=true'].includes(v)) &&
  !h.CapAdd?.length && !h.Binds?.length && !c.Mounts.length &&
  !Object.keys(h.PortBindings || {}).length && !['host'].includes(h.PidMode) && h.IpcMode!=='host')
}
export function isolationOK(results) {
 const expected = ['forward-A','forward-B','reverse-A','reverse-B','parallel-A','parallel-B','stale']
 if (results.length!==expected.length || !expected.every(k=>results.some(x=>x.id===k))) return false
 const probes = results.filter(x=>x.id!=='stale')
 const references = probes.map(x=>x.metrics.signature)
 const distinct = rows=>new Set(rows).size===rows.length
 if (!results.every(x=>x.status==='pass' && x.cleanStart && x.containers?.length && x.containers.every(c=>c.verified && c.removed))) return false
 if (![results.map(x=>x.case_exec_id), results.map(x=>x.db_identity), results.flatMap(x=>x.containers.map(c=>c.id))].every(distinct))return false
 for (const lane of ['A','B']) {
  const set = probes.filter(x=>x.id.endsWith(lane)).map(x=>x.metrics.signature)
  if (!set[0] || !set.every(x=>JSON.stringify(x)===JSON.stringify(set[0])))return false
 }
 const overlap = probes.filter(x=>x.id.startsWith('parallel')).map(x=>x.metrics.window)
 return references.every(Boolean) && JSON.stringify(references[0])!==JSON.stringify(references[1]) &&
   overlap.every(w=>w && w[1]>w[0]) && Math.min(...overlap.map(w=>w[1]))>Math.max(...overlap.map(w=>w[0]))
}
