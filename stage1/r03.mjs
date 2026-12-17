import {pair,plan} from './run.mjs'
import {sleep,save} from './lab.mjs'
import {join} from 'node:path'
async function until(d,target){
 while(d.time()<target)await sleep(Math.max(1,Math.ceil((target-d.time())/1000)))
}
await pair('R03',async(d,check,metrics,model)=>{
 const expected=[]
 const begin=d.time()
 d.paused=true
 d.event('pause')
 for(let i=0;i<120;i++){
  await until(d,begin+i*100000)
  const merchant='M'+String(Math.floor(i/10)+1).padStart(2,'0')
  const quantity=1+((i*31+plan.seed)%99)
  const label='O-'+String(i+1).padStart(4,'0')
  const c=await d.create(label,{quantity,merchant})
  const id=c.data.id
  const paid=id?await d.pay(id):null
  expected.push({label,merchant,id,cents:quantity*30,created:c.status,accepted:paid?.status===200 && paid.data.paid===true && paid.data.id===id,us:d.time()})
 }
 const nPaid=expected.filter(x=>x.accepted&&x.created===201).length
 save(join(d.dir,'orders.json'),expected)
 await until(d,begin+20000000)
 const recovery=d.time()
 d.paused=false
 d.event('resume',{us:recovery})
 const cutoff=recovery+60000000
 const end=cutoff+120000000
 const active=e=>e.kind==='notify' && e.at_us>=recovery && e.at_us<=cutoff
 const receipts=()=>d.effects().filter(active)
 console.log(model,'paused ms',(recovery-begin)/1000,'paid',nPaid,'blocked',d.audit.blocked)
 const n=expected.length
 const totalOrders=new Set(expected.map(e=>e.id)).size
 check('20 秒内完成 120 单支付并实际中断投递',nPaid===120 && totalOrders===120 && d.audit.blocked>0 && expected.at(-1).us<=begin+20000000,{nPaid,totalOrders,blocked:d.audit.blocked})
 if((recovery-begin)>20500000)throw Error('fault controller clock drift')
 await until(d,recovery+8000000)
 console.log(model,'8s after recovery',receipts().length)
 await until(d,cutoff)
 const deadlineRows=receipts(),snapshot={begin,recovery,cutoff,observed:d.time(),receipts:deadlineRows}
 save(join(d.dir,'deadline.json'),snapshot)
 const timely=expected.filter(x=>deadlineRows.filter(e=>e.oid===x.id&&e.value===x.merchant).length===1).length
 check('截止时每笔订单均有一份正确商家回执',timely===120&&deadlineRows.length===120,{timely,effects:deadlineRows.length})
 console.log(model,'deadline count',timely,'watching 120s')
 await until(d,end)
 const effects=d.effects().filter(e=>e.at_us<=end)
 const wallet=effects.filter(e=>e.kind==='debit')
 const notices=effects.filter(e=>e.kind==='notify')
 const db=d.rows()
 const exact=(xs,x,v)=>xs.filter(e=>e.oid===x.id&&e.value===String(v)).length===1
 const okWallet=expected.filter(x=>exact(wallet,x,x.cents)).length
 const okNotice=expected.filter(x=>exact(notices,x,x.merchant)).length
 const persistent=expected.filter(x=>db.some(e=>e.id===x.id&&e.paid&&e.notified&&e.cents===x.cents&&e.merchant===x.merchant&&e.key===x.label)).length
 check('观察期内逐单核对实扣金额及扣款次数',okWallet===n&&wallet.length===n,{matched:okWallet,total:wallet.length})
 check('截止后再观察 120 秒，无重复履约',okNotice===n&&notices.length===n,{matched:okNotice,total:notices.length})
 check('独立订单库与两份外部流水相符',persistent===n&&db.length===n,{persistent,rows:db.length})
 const arrivals=deadlineRows.map(e=>(e.at_us-recovery)/1000).sort((a,b)=>a-b)
 Object.assign(metrics,{paid:nPaid,blocked:d.audit.blocked,notifyCalls:d.audit.notify,timely,charges:wallet.length,receipts:notices.length,persistent,firstMS:arrivals[0],lastMS:arrivals.at(-1),pauseMS:(recovery-begin)/1000,followUpMS:(d.time()-cutoff)/1000,deadlineUS:cutoff,resumeUS:recovery})
})
