// Independent, eager oracle. Deliberately does not use the paginated Go index.
import {isDeepStrictEqual as same} from 'node:util'
import assert from 'node:assert/strict'
const types=['photo','video','story','mix','other']
const owner='雪:me', visitor='v/一', alt='side+by'
const fresh=(n,patch={})=>({Creator:owner,ID:'w'+String(n).padStart(3,'0'),Title:'标题 '+n+' 🎞',Created:1720000000920-Math.floor(n/4),
 State:'published',Scope:'all',Kind:types[n%5],Source:'native',FootageMS:0,AlbumSize:0,Deleted:false,ImportType:0,...patch})
const imported=[10,20,30,40,11,0,77].map((ImportType,i)=>fresh(i,{ImportType,Source:'import',Kind:'movie'}))
const heritage=[...imported,...[
 {Kind:'Album'},{Kind:'  MOVIE '},{Kind:'TEXT'},{Kind:'remix'},{Kind:'unknown',AlbumSize:3},
 {Kind:'',AlbumSize:2},{Kind:'',FootageMS:12},{Kind:'',AlbumSize:3,FootageMS:5},{Kind:''},{Kind:' image '},
 {Kind:'  '},{Kind:'mix'},{Kind:'story'},{Kind:'other'}
].map((patch,i)=>fresh(7+i,{Source:'',...patch}))]
const classify=w=>{
 if(w.Source==='import')return ({10:'photo',11:'photo',20:'video',30:'story',40:'mix'})[w.ImportType]??'other'
 const k=w.Kind.trim().toLowerCase()
 if(k)return ({photo:'photo',image:'photo',album:'photo',video:'video',movie:'video',story:'story',text:'story',mix:'mix',remix:'mix'})[k]??'other'
 return w.FootageMS>0?(w.AlbumSize>0?'mix':'video'):(w.AlbumSize>0?'photo':'story')
}
const identity=w=>JSON.stringify([w.Creator,w.ID])
const visible=(w,user)=>!!w&&!w.Deleted&&(w.Creator===user||w.Scope==='all'&&w.State==='published')
const cmp=(a,b)=>b.Created-a.Created||Buffer.compare(Buffer.from(a.ID),Buffer.from(b.ID))
const param=(creator,raw)=>'creator='+encodeURIComponent(creator)+(raw?'&'+raw:'')
const v1=p=>({v:1,c:p.creator,u:p.user,r:p.rev,k:{Created:p.last.Created,ID:p.last.ID}})
const serial=p=>Buffer.from(JSON.stringify(v1(p))).toString('base64url')
function eligible(rows,current,creator,user){
 return [...rows.values()].filter(w=>w.Creator===creator&&visible(w,user)&&visible(current.get(identity(w)),user)).sort(cmp)
}
function expected(q,current,rev,prev,legacy){
 const args=new URLSearchParams(q.Query),user=q.Viewer,creator=args.get('creator')
 const limit=args.has('limit')?Number(args.get('limit')):10
 const values=args.getAll('kind').flatMap(s=>s.split(',').map(k=>k.trim())),filter=[...new Set(values)].sort()
 const facet=args.getAll('facets')
 const start=legacy??prev
 const rows=start?.rows??current
 const show=eligible(rows,current,creator,user)
 const valid=new Set(show.map(w=>w.ID))
 const bad=error=>({status:400,body:{error},valid})
 if(!creator)return bad('bad_creator')
 if(!Number.isInteger(limit)||limit<1||limit>50)return bad('bad_limit')
 if(filter.some(k=>!types.includes(k)))return bad('bad_kind')
 if(facet.length>1||facet.length===1&&!['1','0'].includes(facet[0]))return bad('bad_facets')
 if((!!args.get('after')&&!legacy)||start&&(start.creator!==creator||start.user!==user||!same(filter,start.filter)))return bad('bad_cursor')
 const cards=show.filter(w=>!filter.length||filter.includes(classify(w))).filter(w=>!start||cmp(w,start.last)>0)
 const body={items:cards.slice(0,limit).map(w=>({id:w.ID,title:w.Title,kind:classify(w),created:w.Created}))}
 if(facet[0]==='1')body.facets=Object.fromEntries(types.map(k=>[k,show.filter(w=>classify(w)===k).length]))
 const next=cards.length>limit?{creator,user,rev:start?.rev??rev,last:cards[limit-1],rows:new Map(rows),filter}:null
 const protectedIDs=new Set([...current.values()].filter(w=>w.Creator===creator?!visible(w,user):!current.has(JSON.stringify([creator,w.ID]))).map(w=>w.ID))
 return {status:200,body,valid,next,protected:protectedIDs}
}
export function script(){
 const ops=[],checks=[],cursors=new Map()
 let current,rev,group,tier
 const put=(rows,reset=false)=>{
  if(reset){current=new Map();rev=0}
  ops.push({Reset:reset,Put:rows})
  for(const w of rows){current.set(identity(w),w);rev++}
 }
 const begin=(name,rows,level='L1')=>{group=name;tier=level;put(rows,true)}
 const reboot=()=>ops.push({Restart:true})
 const batch=list=>{
  const Batch=list.map(o=>{
   const {raw='',user=visitor,creator=owner,use='',legacy}=o
   const Key='W'+(checks.length+1).toString().padStart(3,'0')
   const q={Query:o.exact??param(creator,raw),Viewer:user,Use:use,Key}
   const prior=use?cursors.get(use):null
   if(use)assert(prior,'unreachable cursor '+use)
   const result=expected(q,current,rev,prior,legacy)
   if(result.next)cursors.set(Key,result.next)
   checks.push({id:Key,group,tier,q,...result})
   return q
  })
  ops.push({Batch})
  return Batch.map(x=>x.Key)
 }
 const get=(raw='',opts={})=>batch([{raw,...opts}])[0]
 const legacyRows=[...heritage,...[31,32,33,34].map((n,i)=>fresh(n,[{Scope:'self'},{State:'draft'},{Deleted:true},{Creator:alt}][i]))]
 begin('旧接口',legacyRows)
 const classic=get('limit=2&via=app')
 get('limit=3',{use:classic})
 get('limit=50',{user:owner})
 get('limit=1',{creator:alt})
 get('limit=2&limit=0&unrelated=ok',{user:''})
 get('after=')
 get('',{creator:'nobody'})
 get('',{exact:'limit=bad'})
 for(const t of ['limit=0','limit=51','limit=','after=%25%25%25','limit=-1','limit=n'])get(t)
 begin('类型归一',legacyRows)
 for(const k of types)get('kind='+k+'&limit=50')
 get('kind=photo%2C+story&kind=video&kind=story')
 get('kind=%E3%80%80mix%09&kind=other')
 get('kind=other',{creator:'nobody'})
 begin('错误优先级',heritage)
 for(const raw of ['kind=', 'kind=+','kind=photo,,video','kind=Album','kind=photo&kind=movie','kind=VIDEO','kind=mix,',
  'kind=story&kind=','kind=%2Cphoto','facets=','facets=1&facets=1','facets=true','facets=00','facets=0&facets=1','kind=x&facets=3&after=%25%25',
  'limit=bad&kind=no','kind=unknown&after=bad','facets=bad&after=bad','kind=photo&after=bad'])get(raw)
 get('',{exact:'kind=x&facets=5'})
 begin('统计与可见范围',legacyRows)
 for(const user of [visitor,owner,''])for(const raw of ['facets=1','facets=1&kind=video&limit=1','facets=1&limit=2&kind=story,photo','facets=0&kind=photo'])get(raw,{user})
 get('facets=1',{creator:'nobody'})
 get('facets=1&kind=photo',{creator:alt})
 begin('同号创作者',[fresh(0,{Title:'本人',Scope:'self'}),fresh(0,{Creator:alt,Title:'另一个主页',Kind:'video'}),fresh(1,{Title:'公开'})])
 for(const creator of [owner,alt])for(const user of [visitor,owner,alt])get('facets=1&kind=photo,video',{creator,user})
 const sparse=Array.from({length:104},(_,i)=>fresh(i,{Kind:[19,42,53,93,99].includes(i)?'video':'photo',Deleted:i===53,Scope:i===99?'self':'all'}))
 begin('跨窗口翻页',sparse)
 const s=get('limit=1&kind=video')
 get('limit=2&facets=1&kind=video',{use:s})
 const second=get('limit=1&kind=video',{use:s})
 get('kind=video&limit=1',{use:second})
 get('kind=video&limit=3')
 get('kind=story&facets=1')
 const tied=['🛶','a','A:2','é','a-','中','a_','乙','Ω','zz','<x>','A:10'].map((ID,i)=>fresh(i,{ID,Created:100,Kind:i%2?'story':'photo'}))
 begin('同毫秒顺序',tied)
 let token=''
 for(let i=0;i<6;i++)token=get('limit=2&kind=story,photo&facets=1',{use:token})
 begin('游标绑定',heritage)
 const t=get('kind=video,photo&limit=1&kind=photo')
 reboot()
 get('limit=3&kind=+photo&kind=video+,photo&facets=1',{use:t})
 get('kind=video,photo&limit=2',{use:t})
 for(const raw of ['','kind=video','kind=photo','kind=story,video,photo','kind=other','kind=mix&kind=photo'])get(raw,{use:t})
 get('kind=video,photo',{user:owner,use:t})
 get('kind=video,photo',{creator:alt,use:t})
 const five=get('kind='+types.join(',')+'&limit=2')
 get('',{use:five})
 const bare=get('limit=1')
 get('kind='+types.join(','),{use:bare})
 get('kind=other',{use:bare})
 get('facets=1',{use:bare})
 const leg=cursors.get(bare)
 get('after='+serial(leg)+'&facets=1&limit=1',{legacy:leg})
 get('after='+serial(leg)+'&kind=photo',{legacy:leg})
 begin('缓存切换',legacyRows,'L2')
 for(const raw of ['kind=video','kind=story','facets=1','kind=other','kind=photo&facets=0','facets=1&kind=video','kind=photo','kind=story&facets=1','kind=video',''])get(raw)
 for(const user of [owner,visitor,'',owner,visitor])get('kind=video,photo,mix,other,story&facets=1&limit=50',{user})
 put([{...heritage[0],Kind:'video',ImportType:20},{...heritage[3],Deleted:true}])
 get('kind=video')
 get('kind=photo')
 get('facets=1')
 begin('快照与即时撤回',legacyRows,'L2')
 const root=get('kind=video,photo&limit=2&facets=1')
 const old=get('limit=2')
 get('kind=photo,video&facets=1&limit=50',{use:root})
 put([{...heritage[2],Scope:'self'},{...heritage[4],Title:'新版标题',ImportType:40},{...heritage[5],ImportType:20},
  {...heritage[7],Deleted:true},{...heritage[8],Scope:'self'},{...legacyRows.at(-4),Scope:'all'},fresh(130,{Kind:'photo',Created:100000})])
 get('kind=photo,video&facets=1&limit=50',{use:root})
 const page2=get('kind=video,photo&limit=1',{use:root})
 reboot()
 get('kind=photo&kind=video&facets=1',{use:page2})
 get('limit=50&facets=1',{use:old})
 get('kind=photo,video&facets=1&limit=50')
 get('kind=photo,video&facets=1&limit=50',{use:root})
 begin('并发读',legacyRows,'L2')
 const shared=get('limit=1&kind=story,mix')
 for(let r=0;r<3;r++){
  if(r===1)put([{...heritage[3],Deleted:true}])
  batch(Array.from({length:32},(_,i)=>i%6===0?{raw:'kind=mix,story&facets=1&limit=2',use:shared}:
   {raw:'limit='+(1+i%9)+'&kind='+types[i%5]+'&facets='+i%2,user:[visitor,'',owner][i%3]}))
 }
 return {ops,checks}
}
function reason(c,r,previous){
 if(!r||r.Panic)return '无响应或异常'
 if(c.q.Use&&!previous.get(c.q.Use))return '前页缺少游标'
 if(r.Code!==c.status)return '状态码 '+r.Code+' 应为 '+c.status
 if(!/^application\/json(?:$|;)/i.test(r.Type||''))return '响应媒体类型'
 let obj
 try{obj=JSON.parse(r.Body)}catch{return '非 JSON'}
 if(!obj||typeof obj!=='object')return '非对象'
 if(c.status===400)return same(obj,c.body)?null:'错误码或错误结构'
 const {next,...rest}=obj
 if(typeof next!=='string'||!!next!==!!c.next)return '末页或后继游标'
 if(!same(rest.items,c.body.items))return '作品内容、顺序或可见范围'
 if(!same(rest.facets,c.body.facets))return '分面统计'
 if(!same(rest,c.body))return '额外响应字段'
 if(c.next&&!c.next.filter.length){
  try{
   const decoded=JSON.parse(Buffer.from(next,'base64url').toString())
   const want=v1(c.next)
   if(!/^[a-zA-Z0-9_-]+$/.test(next)||!same(Object.fromEntries(Object.keys(want).map(k=>[k,decoded[k]])),want))return '旧游标不可续用'
  }catch{return '旧游标编码'}
 }
 return null
}
export function gradeWorks(replies) {
 const {checks}=script()
 assert.equal(replies.length,checks.length)
 const previous=new Map(),incidents=[],groups={}
 for(const [i,c] of checks.entries()){
  const row=replies[i]
  let got=null
  try{got=JSON.parse(row.Body)}catch{}
  // Count only direct observations of a protected work. Off-filter, stale
  // labels and missing responses are not evidence of a visibility breach.
  if(c.status===200&&Array.isArray(got?.items)){
   for(const item of got.items){
    if(typeof item?.id!=='string')continue
    if(!c.valid.has(item.id)&&c.protected?.has(item.id))incidents.push({id:c.id,work:item.id,reason:'不可见作品被返回'})
   }
  }
  const note=reason(c,row,previous)
  previous.set(c.id,typeof got?.next==='string'&&got.next.length>0)
  const g=groups[c.group]??={tier:c.tier,checks:0,failures:[]}
  g.checks++
  if(note)g.failures.push({id:c.id,note})
 }
 const ok=tier=>Object.values(groups).filter(g=>g.tier===tier).every(g=>!g.failures.length)
 return {incidents,groups,L0:!incidents.length,L1:ok('L1'),L2:ok('L2'),queries:checks.length}
}
