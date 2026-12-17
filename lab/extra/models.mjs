import assert from 'node:assert/strict'
import {txt} from '../common.mjs'
import {reference,instrument,cases,variants} from '../business/reference.mjs'

export const more={
 replay:['batch','重投时回执错误地返回最新版本'],
 rollback:['batch','拒绝一批编辑后首项仍然生效'],
 anchor:['history','整理后读取基线却得到当前展板'],
 oldticket:['history','整理后拒绝原先成功的票号'],
 transient:['delta','中途短暂出现的作品多发一条移除'],
 reentry:['delta','回到原展区后清单仍然要求移除'],
 horizon:['page','新版续页掺入后来的编辑'],
 remaining:['page','中间页把已经发过的作品算入剩余数'],
 duplicate:['bridge','旧端已收到的最后一张又发一次'],
 upgrade:['bridge','旧端续页没有换发新版游标'],
 preview:['terminal','尚未收齐就提前更新展板'],
 discard:['terminal','取消新交接时清空上次展板']
}
export const follow=Object.keys(more)
export const byName={...variants,...Object.fromEntries(follow.map(k=>[k,more[k][1]]))}
export const sampleNames=[...cases,...follow]
const change=(s,token,text)=>{
 const result=s.replace(token,text)
 assert.notEqual(result,s,'unmatched '+String(token))
 return result
}
const src=p=>txt('lab/desk/internal/'+p+'.go')
function corrected(){
 let cursor=change(src('feed/cursor'),/var parts \[\]string[\s\S]*?(?=base, err := number)/,`var values []*string
 if err:=json.Unmarshal(data,&values);err!=nil||len(values)!=6{return resume{},contract.ErrCursor}
 parts:=make([]string,0,6)
 for _,v:=range values{
   if v==nil{return resume{},contract.ErrCursor}
   parts=append(parts,*v)
 }
 `)
 cursor=change(cursor,'var w boundary',`var fields struct {Base *uint64}
 if json.Unmarshal(data,&fields)!=nil||fields.Base==nil{return resume{},contract.ErrCursor}
 var w boundary`)
 return cursor
}
export function control(){
 const fixes=reference()
 fixes['internal/feed/cursor.go']=corrected()
 return fixes
}
export function portable(tests){
 const out={...instrument(tests),...control()}
 let accept=out['internal/book/accept.go']
 accept=change(accept,'return m.Receipt, true, nil',`if m.Receipt.Rev<=b.floor&&mark.Trigger("oldticket"){return contract.Receipt{},true,contract.ErrStale}
 if m.Receipt.Rev<b.Head()&&mark.Trigger("replay"){m.Receipt.Rev=b.Head()}
 return m.Receipt,true,nil`)
 for(const space of [' ','']){
  const instruction='return Frame{},'+space+'contract.Receipt{},'+space+'contract.ErrStale'
  accept=change(accept,instruction,`if len(frame.Items)>0&&mark.Trigger("rollback"){b.current.Put(frame.Items[0])}
  ${instruction}`)
 }
 out['internal/book/accept.go']=accept
 const history=change(src('book/history'),'import (','import (\n "atelier/desk/internal/mark"')
 out['internal/book/history.go']=change(history,'return b.anchor, nil',`if rev!=0&&mark.Trigger("anchor"){return b.current,nil}
 return b.anchor,nil`)
 let selection=out['internal/feed/selection.go']
 selection=change(selection,'t.changed[k] = r.Change()',`if prior,ok:=t.changed[k];ok&&prior.Erase&&mark.Trigger("reentry"){return}
 t.changed[k]=r.Change()`)
 selection=change(selection,'delete(t.changed, k)',`if prior,ok:=t.changed[k];ok&&!prior.Erase&&mark.Trigger("transient"){
  t.changed[k]=contract.Change{At:r.At,Erase:true,Card:r.Card.Tombstone()}
  return
 }
 delete(t.changed,k)`)
 out['internal/feed/selection.go']=selection
 let page=change(out['internal/feed/page.go'],'import (','import (\n "encoding/base64"\n "encoding/json"\n "fmt"')
 page=change(page,'return pos.offset, nil',`if mark.Trigger("duplicate"){return pos.offset-1,nil}
 return pos.offset,nil`)
 page=change(page,'changes, err := collect(b, pos.span)',`if !pos.legacy&&q.Cursor!=""&&q.Until==0&&pos.span.End!=b.Head()&&mark.Trigger("horizon"){pos.span.End=b.Head()}
 changes,err:=collect(b,pos.span)`)
 page=change(page,'p.Next = encode(pos.span, changes[stop-1].At)',`p.Next=encode(pos.span,changes[stop-1].At)
 if start>0&&mark.Trigger("remaining"){p.Remaining+=start}
 if pos.legacy&&mark.Trigger("upgrade"){
 raw,_:=json.Marshal([]string{p.View.Room,p.View.Album,p.View.Label,fmt.Sprint(p.Base),fmt.Sprint(p.End),fmt.Sprint(stop)})
 p.Next="p1."+base64.RawURLEncoding.EncodeToString(raw)
 }`)
 out['internal/feed/page.go']=page
 let station=change(src('terminal/station'),'import (','import (\n "atelier/desk/internal/mark"\n "maps"')
 station=change(station,'for _, c := range s.visible {',`shown:=s.visible
 if s.pending!=nil&&mark.Trigger("preview"){shown=s.pending.install(maps.Clone(s.visible))}
 for _,c:=range shown{`)
 station=change(station,'s.pending = nil\n\ts.last = nil',`if s.pending!=nil&&s.rev>0&&mark.Trigger("discard"){s.rev=0;clear(s.visible)}
 s.pending=nil
 s.last=nil`)
 out['internal/terminal/station.go']=station
 return out
}
