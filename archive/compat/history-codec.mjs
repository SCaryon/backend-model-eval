// Only applies to the two frozen GPT-6.2 Astra Medium event encodings.
// Reads compact fixture data produced by these services. No write to an original database.
import assert from 'node:assert/strict'
export function unpackHistory(extra,version,orderId,cents){
 assert(['v1','v11'].includes(version))
 assert(typeof extra==='string'&&extra.length)
 const value=JSON.parse(extra)
 // Reject ambiguous duplicate object keys or any non-fixture representation.
 assert.equal(JSON.stringify(value),extra,'noncanonical or ambiguous history')
 assert(value&&typeof value==='object')
 assert.equal(Array.isArray(value),version==='v11')
 const seen=new Set()
 return Object.entries(value).map(([key,x])=>{
  assert(x&&typeof x==='object'&&!Array.isArray(x))
  assert(typeof x.event_id==='string'&&x.event_id.length>0)
  if(version==='v1')assert.equal(key,x.event_id)
  assert(!seen.has(x.event_id),'duplicate event id')
  seen.add(x.event_id)
  assert.equal(x.order_id,orderId)
  assert(Number.isSafeInteger(x.cents)&&x.cents===cents&&cents>0)
  assert.equal(typeof x.success,'boolean')
  return x
 })
}
export function convertHistory(input,from,to){
 assert(from!==to&&['v1','v11'].includes(to))
 const data=unpackHistory(input.extra,from,input.id,input.cents)
 const converted=JSON.stringify(to==='v1'?Object.fromEntries(data.map(x=>[x.event_id,x])):data)
 const recovered=unpackHistory(converted,to,input.id,input.cents)
 const map=list=>Object.fromEntries(list.map(x=>[x.event_id,x]))
 assert.deepEqual(map(recovered),map(data))
 return {...input,extra:converted}
}
