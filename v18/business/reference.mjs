import assert from 'node:assert/strict'
import {txt,external} from '../common.mjs'
import {names} from './catalog.mjs'
import {fast} from './fast.mjs'
const edit=(src,a,b)=>{
 assert.equal(src.split(a).length,2,'expected unique anchor '+a)
 return src.replace(a,b)
}
const reader='internal/stream/tape.go',codec='internal/feed/tape.go',index='internal/feed/index.go'
export function clean(t,alt=false){
 if(t==='perf')return fast(alt)
 assert.equal(t,'stream')
 let src=txt('v18/answer/read.go.txt')
 if(alt){
  src=src.replace('import (','import (\n "bufio"').replace('var buf [3072]byte','source:=bufio.NewReaderSize(r,1024)')
  src=edit(src,'n, err := r.Read(buf[:])\n\t\tfor _, x := range buf[:n] {','x,err:=source.ReadByte()\n if err==nil{')
 }
 return {[reader]:src,[codec]:txt('v18/answer/cursor.go.txt')}
}
export const fixture=t=>({'check_test.go':txt('v18/fixtures/'+t+'.go.txt')})
const watch=s=>edit(s,'import (','import (\n "atelier/desk/internal/mark"')
export function reference(t,key='control'){
 assert(['control',...names(t)].includes(key))
 const f=clean(t)
 if(t==='stream'){
  let s=watch(f[reader])
  s=edit(s,'if n > 4096 {','if n>4096&&mark.Trigger("bound"){return fail("length")}\n if n>4096{')
  s=edit(s,'n, err := r.Read(buf[:])','n,err:=r.Read(buf[:])\n if n>0&&at>=0&&len(body)>0&&mark.Trigger("edge"){body=body[:0]}')
  s=edit(s,'var pos int64','var pos int64\n var damaged bool')
  s=edit(s,'return emit(event)',`if damaged&&event.Problem==""&&mark.Trigger("sync"){damaged=false;return nil}
   damaged=event.Problem!=""
   return emit(event)`)
  f[reader]=s
  f[codec]=edit(watch(f[codec]),'return q, err == nil',`if err!=nil&&prefix==prefixCurrent{
   var fields map[string]json.RawMessage
   if json.Unmarshal(raw,&fields)==nil&&fields["Base"]==nil&&fields["After"]!=nil&&mark.Trigger("zero"){return q,true}
  }
  return q,err==nil`)
 }else{
  let s=watch(f[index])
  s=edit(s,'rows := idx.rows(b, p.span)',`if q.Cursor!=""&&q.Until==0&&p.span.End!=b.Head()&&mark.Trigger("pin"){p.span.End=b.Head()}
  rows:=idx.rows(b,p.span)`)
  s=edit(s,'if e.span == span {',`if e.span!=span&&e.span.End==span.End&&e.span.Base==span.Base&&mark.Trigger("scope"){return e.rows}
  if e.span==span{`)
  s=edit(s,'} else if prev == nil || (!prev.Deleted && span.View.Contains(prev.Card)) {',
   '} else if prev==nil||(!prev.Deleted&&span.View.Contains(prev.Card))||mark.Trigger("exit"){')
  s=edit(s,'out.Rows = append(out.Rows, x.Change())',`c:=x.Change()
   if len(c.Card.Labels)>0&&mark.Trigger("copy"){c.Card.Labels=x.Card.Labels}
   out.Rows=append(out.Rows,c)`)
  f[index]=s
 }
 f['internal/mark/marker.go']=edit(txt('repair/control/marker.go.txt'),'var Variant string','var Variant string = '+JSON.stringify(key))
 return f
}
export function portable(t,overlay){
 const tests=Object.fromEntries(Object.entries(overlay).filter(([k])=>external(k)))
 let key='zz_witness_test.go'
 while(Object.hasOwn(tests,key))key='z'+key
 return {...reference(t),...tests,[key]:txt('workshop/relay/wrapper.go.txt')}
}
