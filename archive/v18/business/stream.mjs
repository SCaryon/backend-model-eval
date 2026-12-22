import assert from 'node:assert/strict'
import {crc32} from 'node:zlib'
import {zone,query} from '../../lab/business/oracle.mjs'
const B=x=>Buffer.isBuffer(x)?x:Buffer.from(x)
const start=B('\x1e'),end=B('\x1f')
const crc=data=>crc32(data).toString(16).padStart(8,'0')
export function frame(body,len=B(body).length,sum=crc(B(body))){
 return Buffer.concat([start,B(len+':'+sum+':'),B(body),end])
}
export function streams(t,race){
 const n=t.n,room=['河岸','一号 / B','été'][n-1],v=zone(room,'','霜')
 const r=JSON.stringify(room)
 const modern=`{"View":{"Room":${r},"Label":"霜"},"Base":0,"End":5,"After":{"Rev":4,"Pos":1}}`
 const old=JSON.stringify([room,'','霜','0','5','2'])
 const plain=body=>({raw:B(body),skip:true})
 const good=(data,version=2,until=5,base=0,view=v)=>({raw:frame(data),Query:query(view,base,until,50,'p'+version+'.'+B(data).toString('base64url'))})
 const bad=(raw,Problem)=>({raw:B(raw),Problem})
 const invalid=data=>bad(frame(data),'payload')
 const a=good(old,1),b=good(modern)
 const blank=query(zone(''),0,0,0)
 function sample(parts,note,opts={}){
  let at=0,repeat=0
  const events=[],left=[],right=[]
  let side=left
  for(const p of parts){
   if(!p.skip)events.push({At:at,Query:p.Query?{...p.Query,Until:Number(p.Query.Until)}:blank,Problem:p.Problem??'',ExactEnd:String(p.Query?.Until??0)})
   side.push(p.raw)
   at+=p.raw.length
   if(p.repeat){
    assert(!repeat)
    repeat=p.repeat;at+=repeat;side=right
   }
  }
  const Stream={Left:Buffer.concat(left).toString('base64'),Right:Buffer.concat(right).toString('base64'),Repeat:repeat,
   Chunks:[n,3,1,7,19],Both:n!==2,...opts}
  const halt=Stream.Cancel&&Stream.Cancel<=events.length
  const want={Events:halt?events.slice(0,Stream.Cancel):events,End:halt?'cancel':Stream.Source?'source':'',Late:false}
  t.add('decode',{Stream},want,note)
 }
 t.start('edge','切换读取块时保留已读前缀')
 for(const Chunks of [[1],[3],[16,2,1,7],[a.raw.length-2,1,64],[4096]]){
  sample([plain('注释\x1f'),a,b,plain('..'),b,a],'两代交接条连续到达，块长 '+Chunks,{Chunks,Both:true})
 }
 t.start('zero','缺失和显式零不同')
 sample([b,invalid(modern.replace('"Base":0,','')),b],'零起点可以接续，省略起点须拒绝')
 sample([a,invalid(old.replace('""','null')),a],'旧端空选区不能写成空值')
 t.start('sync','跨记录恢复')
 const broken=bad(frame(old,undefined,'ffffffff'),'checksum')
 sample([a,broken,b],'坏校验后紧接好记录')
 sample([a,bad(frame(old,19),'length'),b,bad(frame(old,400),'length'),a],'不能按错误的长度跳过下一条')
 sample([a,bad(start,'cut'),bad('\x1e19:abc','cut'),b,plain('\x1f'),bad('\x1ejunk','cut')],'新起点打断、噪声和末尾不完整')
 sample([a,bad(frame(old,'04'),'header'),b,bad(frame(old,undefined,'Bad00000'),'header'),a],'不合法的头')
 sample([a,bad('\x1e\x1f','header'),bad('\x1e1:b:\x1f','header'),bad(frame(''),'payload'),b],'空记录与空内容')
 t.start('bound','长度上限和内存边界')
 sample([a,bad(frame('x',4097),'size'),b],'声明超出上限即报 size')
 sample([a,bad(frame('x','9'.repeat(120)),'size'),b,bad(frame('x',0),'length'),a],'超出机器整数的规范长度')
 const roomBytes=B(modern).length
 sample([good(modern+' '.repeat(4096-roomBytes)),bad(frame(modern+' '.repeat(4097-roomBytes)),'size'),a],'恰好达到载荷上限的合法记录仍应接收',{Chunks:[8192]})
 sample([bad('\x1e'+'x'.repeat(4128)+'\x1f','header'),bad('\x1e'+'x'.repeat(4129)+'\x1f','size'),b],'实际长度边界')
 sample([a,{...bad('\x1e1:00000000:','size'),repeat:race?131072:32*1024*1024},plain('\x1f'),b],'读完较长的破损片段后继续交接',{Chunks:[32768]})
 sample([{...bad(start,'size'),repeat:5200},a],'超长且未闭合，下一帧沿用准确字节位置',{Chunks:[97]})
 t.start('syntax','两种游标的合法性')
 const pretty=JSON.stringify(JSON.parse(modern),null,2)
 sample([good(pretty),good('  '+old+'\n',1),good(modern.replace('"Base"','"B\\u0061se"')),a],'原始空白、转义及编码不得改写')
 sample([good(modern.replace('"Pos":1','"Pos":64')),good(old.replace('"2"]','"1073741824"]'),1)],'允许末端合法数值')
 const max='9223372036854775807'
 const maxModern=modern.replace('"End":5','"End":'+max)
 // Preserve integer text in the raw cursor and compare the exact decimal
 // value emitted by Go through the side channel used by the stream driver.
 sample([good(maxModern,2,max),invalid(maxModern.replace(max,'9223372036854775808')),b],'最大版本必须精确保留，超出则拒绝')
 const examples=[
  modern.replace('"Base":0','"Base":0,"B\\u0061se":0'),modern.replace('"End":5','"end":5'),modern.replace('"Room":','"Room":"k","Room":'),
  modern.replace('"Pos":1','"Pos":1,"Pos":1'),modern.replace('"Room":','"Album":null,"Room":'),modern.replace('"Base":0','"Base":null'),
  modern.replace('"End":5','"End":5.0'),modern.replace('"Base":0','"Base":5'),modern.replace('"Rev":4','"Rev":6'),modern.replace('"Rev":4','"Rev":0'),
  modern.replace('"Pos":1','"Pos":65'),modern.replace('"Pos":1','"Pos":0'),modern.replace('"Label":','"other":0,"Label":'),
  modern+'{}',modern+'q',old.replace('"2"]','"02"]'),old.replace('"2"]','"0"]'),old.replace('"2"]','"1073741825"]'),
  old.replace('"0"','0'),old.replace('"5"','"9223372036854775808"'),old.replace(r,'""'),old.replace('"2"]','"2","3"]'),
  JSON.stringify({}),JSON.stringify(null),B(modern).map((x,i)=>i===modern.indexOf(room)?255:x)
 ]
 for(const [i,x] of examples.entries())sample([a,invalid(x),b],'载荷差异 '+(i+1))
 t.start('io','处理最后的字节并在调用方停止时返回')
 sample([a,b],'首条就绪必须先交付',{Gate:a.raw.length,Chunks:[4096]})
 sample([b,a],'读取器在最后一块同时报告读取错误',{Source:true,Both:true,Chunks:[4096]})
 sample([a,bad('\x1eabc','cut')],'读取错误前先交付断尾',{Source:true,Both:true})
 sample([a,b,broken],'回调要求停止后不得请求下一块',{Cancel:1,Chunks:[a.raw.length]})
 sample([a,broken,b],'同块内回调停止优先于读取错误',{Source:true,Both:true,Cancel:2,Chunks:[4096]})
 sample([bad('\x1e','cut')],'不完整记录的回调也能终止读取',{Source:true,Both:true,Cancel:1})
 sample([plain('噪声')],'只有无关数据',{Chunks:[1]})
 sample([],'空流')
 t.start('chain','按固定种子混合交接')
 let state=901+n
 function pick(n){state=(Math.imul(state,1664525)+1013904223)>>>0;return state%n}
 for(let j=0;j<6;j++){
  const parts=Array.from({length:22},()=>[a,b,broken,invalid(old+'?'),bad('\x1emissing','cut'),bad(frame('ok',5),'length'),good(pretty)][pick(7)])
  sample(parts,'多台设备交替交班 '+(j+1),{Chunks:Array.from({length:7},()=>1+pick(121)),Both:j%2===0})
 }
}
