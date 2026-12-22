import {isDeepStrictEqual as same} from 'node:util'
import {plan} from './scenarios.mjs'
import {groups} from './tape.mjs'
import {self,transfer} from './tests.mjs'

const lists=new Set(['Cards','Labels','Rows','Sections'])
const cursors=new Set(['Cursor','First','Start','Next'])
function semantic(x,k=''){
 if(x===null&&lists.has(k))return []
 if(Array.isArray(x))return x.map(y=>semantic(y))
 if(x&&typeof x==='object')return Object.fromEntries(Object.entries(x).map(([k,v])=>[k,semantic(v,k)]))
 if(typeof x==='string'&&cursors.has(k)&&/^p2\.[\w-]+$/.test(x)){
  try{
   const bytes=Buffer.from(x.slice(3),'base64url')
   if(bytes.toString('base64url')===x.slice(3))return {format:2,value:JSON.parse(bytes)}
  }catch{}
 }
 return x
}
const show=x=>JSON.stringify(x)?.slice(0,100)??'无'
function reason(actual,want,path='返回值'){
 if(Array.isArray(want)&&Array.isArray(actual)&&actual.length!==want.length)return path+' 条数期望 '+want.length+'，实际 '+actual.length
 if(actual&&want&&typeof actual==='object'&&typeof want==='object'){
  for(const k of Object.keys(want))if(!same(actual[k],want[k]))return reason(actual[k],want[k],path+'.'+k)
 }
 return path+' 期望 '+show(want)+'，实际 '+show(actual)
}
export function grade(out,p){
 const arr=Array.isArray(out)?out:[],seen=new Map()
 return p.facts.map((fact,i)=>{
  const {id,group,error,parallel}=fact
  const expected=fact.data,a=arr[i],op=p.input.Ops[i]
  const result={id,key:id,group,errors:[],n:parallel?.length??1}
  const fail=why=>result.errors.push(why)
  if(!a||a.ID!==id){result.missing=true;result.n=0;return result}
  if(i===0&&arr.length!==p.facts.length)fail('返回记录总数不符')
  if(a.Error!==error)fail('期望 '+(error||'成功')+'，实际 '+(a.Error||'成功'))
  else if(parallel){
   if(!Array.isArray(a.Data)||a.Data.length!==parallel.length)fail('并发响应数不符')
   else parallel.forEach((options,j)=>{
    const r=a.Data[j]
    if(r?.Error!==''||!options.some(o=>same(semantic(o),semantic(r.Data))))fail('序号 '+j+' 未对应任一完整时刻')
   })
  }else{
   const actual=semantic(a.Data),want=semantic(expected)
   if(!same(actual,want))fail(reason(actual,want))
   if(!error&&op.Action==='pull'){
    const expectedStart=op.Source?seen.get(op.Source):op.Query.Cursor
    if(expectedStart!==a.Data?.Start)fail('没有原样回显游标')
    seen.set(id,a.Data?.Next)
   }
  }
  return result
 })
}
export const suite={plan,groups,grade,self,transfer}
