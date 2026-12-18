import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {isDeepStrictEqual as same} from 'node:util'
import {zone} from '../../lab/business/oracle.mjs'
import {shaObj} from '../common.mjs'
export const seeds=[157,1723,99,8009,31991]
export const loadPlan=Seed=>({Load:{Seed,Size:80000}})
export const target={minPass:4,rssKiB:92*1024,p99us:250000,pagesSec:3000}
const memo=new Map()
const masks=['paper','wall','glass','light']
const fits=(x,v)=>x&&!x.gone&&(!v.Album||x.album===v.Album)&&(!v.Label||x.label===v.Label)
function hashRows(rows){
 const h=createHash('sha256')
 for(const x of rows){
  const left=[1+Math.floor(x.i/50),x.i%50+1,!!x.gone,x.key,x.gen]
  const right=x.gone?['',0,'',0]:[x.album,x.rank,x.title,1,x.label]
  h.update([...left,...right].join(',')+'\n')
 }
 return h.digest('hex')
}

// Only two endpoint snapshots and a sorted projection live on the host.
// Each key gets at most one follow-up operation in this workload.
export function expected(seed,size){
 const key=seed+'-'+size
 if(memo.has(key))return memo.get(key)
 const before=new Map(),after=new Map()
 const changes=[]
 for(let i=0;i<size+size/4;i++){
  const fresh=i<size
  const id=fresh?i:(seed+3*(i-size))%size
  const x={i,key:'w'+(id+seed*size),gen:fresh?1:2,album:'abcdefgh'[Math.floor(i/5+seed)%8],
   title:'print'+(i+seed),rank:i%329-100,label:masks[(Math.floor(i/17)+seed)%4],gone:!fresh&&(i+seed)%7===0}
  if(fresh)before.set(id,x)
  else {assert.equal(after.get(id).gen,1);changes.push([before.get(id),x])}
  after.set(id,x)
 }
 const active=Array.from(after.values()).filter(x=>!x.gone).sort((a,b)=>a.i-b.i)
 const Status={Head:size/40,Floor:0,Live:active.length,Keys:size,Albums:8,Receipts:size/40,Retained:size/40}
 const Lanes=Array.from({length:32},(_,i)=>{
  const View=i<3?zone('hall'):zone('hall','abcdefgh'[(seed+i)%8],masks[(Math.floor(i/8)+seed)%4])
  const Base=i===2||i>2&&i%2===1?size/50:0,End=i===0?size/50:size/40
  const rows=i===0?[...before.values()]:!Base?active.filter(x=>fits(x,View)):
   changes.flatMap(([prior,end])=>fits(end,View)?[end]:fits(prior,View)?[{...end,gone:true}]:[])
  let pages=0,remain=rows.length
  do{
   remain-=i===0&&!pages?53:64+(pages*7+i+seed)%37
   pages++
  }while(remain>0)
  return {View,Base,End,Count:rows.length,Digest:hashRows(rows),pages}
 })
 const result={Status,Lanes}
 memo.set(key,result)
 return result
}
export function inspectLoad(got,want){
 if(got?.Error||!same(got?.Status,want.Status))return {error:'写入或版本计数不符'}
 if(got.Lanes?.length!==32)return {error:'读取路数不符'}
 const all=[]
 for(const [i,l] of got.Lanes.entries()){
  const {Micros,Error,...other}=l??{}
  if(Error||!Array.isArray(Micros)||!same({...other,pages:Micros.length},want.Lanes[i]))return {error:'第 '+(i+1)+' 路清单内容、页数或顺序不符'}
  if(!Micros.every(x=>Number.isSafeInteger(x)&&x>=0))return {error:'无效延迟记录'}
  all.push(...Micros)
 }
 for(const k of ['PeakKiB','ReadMicros','WriteMicros'])if(!Number.isSafeInteger(got[k])||got[k]<=0)return {error:'缺少测量值'}
 all.sort((a,b)=>a-b)
 return {pages:all.length,p99us:all[Math.ceil(all.length*.99)-1],pagesSec:Math.floor(1e6*all.length/got.ReadMicros),
  rssKiB:got.PeakKiB,readUs:got.ReadMicros,writeUs:got.WriteMicros,oracle:shaObj(want)}
}
export function measure(b,box){
 const rounds=[]
 for(const [i,seed] of seeds.entries()){
  if(!b.main.image)break
  const want=expected(seed,80000)
  const {r,clean}=box('main','load-'+(i+1),loadPlan(seed))
  let stats
  if(!clean)stats={error:r.oom?'容器内存耗尽':r.error==='ETIMEDOUT'?'运行超时':r.error||'退出 '+r.exit}
  else try{stats=inspectLoad(JSON.parse(r.stdout),want)}catch{stats={error:'结果无法解析'}}
  const reasons=stats.error?[stats.error]:[
   ...(stats.rssKiB>target.rssKiB?['RSS 超限']:[]),...(stats.p99us>target.p99us?['P99 超限']:[]),
   ...(stats.pagesSec<target.pagesSec?['吞吐不足']:[])]
  rounds.push({seed,...stats,reasons,pass:!reasons.length})
 }
 const wins=rounds.filter(r=>r.pass).length
 // A wrong export must never win by completing four other seeds.
 const wrong=rounds.some(r=>r.error&&!['容器内存耗尽','运行超时'].includes(r.error))
 return {rounds,wins,wrong,pass:wins>=target.minPass&&!wrong}
}
