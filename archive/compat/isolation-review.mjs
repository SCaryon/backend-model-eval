// Evaluate the submitted write and held reply separately from a read discarded
// during shutdown. No accepted request or side effect can be waived here.
export function reviewFence(r,e){
 if(!r.cleanStart||r.problem||r.infrastructure||e.suppressed||e.transportError||r.id!=='stale')return null
 if(r.containers.length!==2||!r.containers.every(c=>c.verified&&c.removed))return null
 if(!['fail','pass'].includes(r.status)||r.checks.length!==3||!r.checks[0].pass||!r.checks[2].pass)return null
 const events=e.events,of=t=>events.filter(v=>v.type===t),at=x=>events.indexOf(x)
 const [revoke]=of('revoke'),boot=of('boot')[1],held=of('holdReply')[0],reply=of('staleReplyDropped')[0]
 const dropped=of('staleRequestDropped'),reads=dropped.filter(v=>v.kind==='all'),writes=dropped.filter(v=>v.kind==='put')
 if(!revoke||!boot||!held||!reply||of('holdReply').length!==1||of('staleReplyDropped').length!==1)return null
 if(revoke.generation!==1||boot.generation!==2||held.generation!==1||reply.from!==1||reply.to!==2||reply.seq!==held.seq)return null
 if(writes.length!==1||writes[0].generation!==2||writes[0].seq!==1||dropped.length!==reads.length+1)return null
 if(!reads.every(x=>x.generation===1&&at(revoke)<at(x)&&at(x)<at(boot)))return null
 const retry=of('replay').find(x=>x.kind==='debit'&&x.oid==='O-shared')
 if(!retry||![held,revoke,boot,reply,writes[0],retry].every((x,i,a)=>i===0||at(x)>at(a[i-1])))return null
 const counters=r.checks[1].actual
 if(counters.requests!==dropped.length||counters.replies!==1||r.metrics.requestsDropped!==dropped.length||
    r.metrics.repliesDropped!==1||r.checks[1].pass!==(reads.length===0))return null
 if(e.audit.put!==of('put').length||events.slice(at(revoke),at(retry)).some(x=>x.type==='put'||x.type==='effect'))return null
 if(e.effects.length!==2||!e.effects.every(x=>x.oid==='O-shared')||
    e.effects[0].kind!=='debit'||e.effects[0].value!=='60'||e.effects[1].kind!=='notify'||e.effects[1].value!=='M01')return null
 const [row]=e.rows
 if(e.rows.length!==1||row.id!=='O-shared'||row.cents!==60||row.merchant!=='M01'||!row.paid||!row.notified)return null
 return {readDrops:reads.length,writeDrops:writes.length,replyDrops:1}
}
