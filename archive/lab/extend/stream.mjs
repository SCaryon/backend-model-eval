import assert from 'node:assert/strict'
import {isDeepStrictEqual as same} from 'node:util'
import {shaObj} from '../common.mjs'
const stats=(Accepted,Started,Active,Queued,Succeeded=0,Failed=0,Canceled=0)=>({Accepted,Started,Active,Queued,Succeeded,Failed,Canceled})
export const streamGroups={generation:'多代会话的在途与排队',live:'旧会话停止后新路由',drain:'全局退出等待',fifo:'满额投递与票据',cut:'同时投递和停止'}
const key=n=>String(n).padStart(2,'0')
export function stream(n,race=false){
 assert([1,2,3].includes(n))
 const input={Round:n,GuardMS:race?3000:1000,Keep:[0,6,13][n-1],Producers:[7,13,17][n-1]}
 const expected={}
 for(let i=0;i<15;i++){
  const data={open:'ok',started:8,full:stats(88,8,8,80),stop:'canceled',cancel:8,queued:Array(80).fill('stopped'),
   inflight:stats(88,8,8,0,0,0,80),early:false,still:8,stopped:'ok',closed:true,receipts:Array(8).fill('stopped'),
   final:stats(88,8,0,0,0,0,88),again:'ok'}
  if(i!==input.Keep)data.next='ok'
  for(const [k,v] of Object.entries(data))expected['generation.'+key(i)+'.'+k]=v
 }
 expected['generation.backlog']='deadline'
 const group=(name,items)=>{for(const [k,v] of Object.entries(items))expected[name+'.'+k]=v}
 group('live',{open:'ok',first:'ok',stats:stats(15,15,0,0,15)})
 group('drain',{begin:'canceled',live:true,old:false,wait:'deadline',complete:'ok',again:'ok'})
 const order={},status=[]
 for(let i=0;i<2000;i++){
  const t=String((i*11+n)%input.Producers)
  ;(order[t]??=[]).push('folder/'+i)
  status.push(i%10===7?'render':'ok')
 }
 group('fifo',{status,repeat:status,drain:'ok',order,overlap:0,invalid:0,stats:stats(2000,2000,0,0,1800,200)})
 for(let i=0;i<8+n;i++)expected['cut.'+key(i)]={simultaneous:64}
 const meta={generations:16,workers:8,backlog:80,published:2000,retiring:15,queued:1200,overlapAttempts:(8+n)*64}
 return {input,expected,meta,signature:shaObj({input,expected,meta})}
}
function simultaneous(x,n){
 const errors=[]
 if(![x.Offered,x.Settled,x.Calls].every(a=>a.length===n))return ['并发记录条数']
 let accepted=0,invoked=0,ok=0
 const fail=(i,k)=>{if(errors.length<4)errors.push(i+' '+k)}
 if(x.Stop!=='ok'||x.Close!=='ok'||!x.Done)errors.push('收尾未完成')
 for(let i=0;i<n;i++){
  const a=x.Offered[i],b=x.Settled[i],c=x.Calls[i]
  if(![0,1].includes(c))fail(i,'回调次数 '+c)
  if(a==='ok'){
   accepted++;invoked+=c
   if(b==='ok'){ok++;if(c!==1)fail(i,'成功但没有回调')}
   else if(b!=='stopped')fail(i,'票据 '+b)
  }else if(!['absent','closed','stopped'].includes(a)||b!==''||c!==0)fail(i,'未受理的投递 '+a+'/'+b+'/'+c)
 }
 const started=x.State.Started
 if(!Number.isInteger(started)||started<invoked||started>accepted||!same(x.State,stats(accepted,started,0,0,ok,0,accepted-ok)))errors.push('终态计数与受理、回调或票据不一致')
 return errors
}
export function inspectStream(out,p){
 assert(Array.isArray(out))
 const seen=new Map(out.map(row=>[row.Key,row.Value]))
 assert.equal(seen.size,out.length)
 const rows=[]
 const problem=(id,errors,missing=false)=>{
  const group=id.endsWith('.next')?'live':id.split('.')[0]
  assert(Object.hasOwn(streamGroups,group))
  rows.push({id,group,key:id,n:missing?0:1,missing,errors})
 }
 for(const [id,w] of Object.entries(p.expected)){
  if(!seen.has(id)){problem(id,['缺少观察记录'],true);continue}
  const got=seen.get(id)
  if(id.startsWith('cut.'))problem(id,simultaneous(got,w.simultaneous))
  else if(same(got,w))problem(id,[])
  else if(Array.isArray(w)&&Array.isArray(got)){
   const i=w.findIndex((a,k)=>!same(a,got[k]))
   problem(id,[i===-1?'结果长度不符':'第 '+(i+1)+' 个结果为 '+String(got[i])+'，预期 '+w[i]])
  }else problem(id,[JSON.stringify(got).slice(0,145)+'，预期 '+JSON.stringify(w).slice(0,145)])
 }
 for(const id of seen.keys())if(!Object.hasOwn(p.expected,id))problem(id,['提前中断 '+JSON.stringify(seen.get(id))])
 return rows
}
