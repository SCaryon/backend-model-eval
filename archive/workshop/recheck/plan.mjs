import assert from 'node:assert/strict'
import {Script} from '../business/tape.mjs'
import {migrate} from '../business/migrate.mjs'
import {zone,photo,batch,query,oldCursor,markToken} from '../../lab/business/oracle.mjs'
import {suite} from '../business/plan.mjs'
export const subject='migrate'
export const origin='neon-high-migrate-3'
export const cursor='internal/feed/cursor.go'
export const edge=['encoding-003','encoding-004','encoding-006','encoding-007']
export const group='Base64 编码层不接受回车和换行'
// The original reference remains unchanged. Apply exactly this edit to a copy.
export function corrected(overlay){
 const before=overlay[cursor]
 const line='raw, err := base64.RawURLEncoding.Strict().DecodeString(payload)'
 const check='if strings.ContainsAny(payload, "\\r\\n") {\n\t\treturn resume{}, contract.ErrCursor\n\t}\n\t'
 assert.equal(before.split(line).length,2)
 const after=before.replace(line,check+line)
 assert.equal(after.replace(check,''),before)
 return {...overlay,[cursor]:after}
}
export function followPlan(n,race=false){
 const t=new Script(subject,n)
 migrate(t)
 t.start('chain','补充复核，首代和新版编码层的换行')
 t.group='encoding'
 const room=['paper','交接单','summer/K'][n-1],v=zone(room)
 t.post(batch(room,'shift',Array.from({length:5},(_,j)=>photo('pic-'+j,n))))
 const q=c=>query(v,0,0,1,c)
 const start={Rev:1,Pos:n}
 const tokens=[oldCursor(v,0,1,n),markToken({View:v,Base:0},1,start)]
 for(const token of tokens){
  const offset=6+n
  const version=token.slice(0,2)
  t.pull(q(token),{offset:n,end:1},version+' 完整的续传记录应可接续')
  for(const [ch,mark] of [['\r','CR'],['\n','LF']]){
   const altered=token.slice(0,offset)+ch+token.slice(offset)
   assert.equal(altered.replace(ch,''),token)
   t.pull(q(altered),{error:'cursor'},version+' 的 URL Base64 文本中间多了 '+mark)
  }
 }
 // Legal JSON whitespace inside a correctly encoded token must still work.
 for(const token of tokens){
  const json=JSON.parse(Buffer.from(token.slice(3),'base64url').toString())
  const value=token.slice(0,3)+Buffer.from(JSON.stringify(json,null,2)).toString('base64url')
  t.pull(q(value),{offset:n,end:1},token.slice(0,2)+' 的 JSON 字段间允许空白')
 }
 const p=t.build(race)
 assert.deepEqual(p.facts.filter(x=>x.group==='encoding'&&x.error==='cursor').map(x=>x.id),edge)
 assert.equal(p.meta.points.encoding,9)
 return p
}
export function followSuite(){
 const s=suite(subject)
 return {...s,plan:followPlan,groups:{...s.groups,encoding:group}}
}
