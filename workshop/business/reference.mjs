import assert from 'node:assert/strict'
import {txt,tree,external} from '../common.mjs'
import {names} from './catalog.mjs'

// The plain repair has no counters and is also compiled without test scaffolding.
export function clean(task){
 const dir='workshop/answer/'+task
 return Object.fromEntries(tree(dir).map(path=>[path.slice(0,-4),txt(dir+'/'+path)]))
}
export const fixture=t=>({'checks_test.go':txt('workshop/fixtures/shared.go.txt')+'\n'+txt('workshop/fixtures/'+t+'.go.txt')})
const edit=(s,a,b)=>{
 const r=s.replace(a,b)
 assert.notEqual(r,s,'missing anchor '+a)
 return r
}
const watched=(s,extra='')=>edit(s,'import (','import (\n "atelier/desk/internal/mark"\n'+extra+'\n')

function migrate(out){
 let a=watched(out['internal/feed/cursor.go'])
 a=edit(a,'if v == nil {',`if v == nil && (i==1||i==2) && mark.Trigger("blank"){continue}
 if v == nil {`)
 a=edit(a,'if fields[k] == nil {',`if fields[k]==nil && k=="Base" && mark.Trigger("fields"){continue}
 if fields[k]==nil {`)
 a=edit(a,'|| fields[name] != nil {','|| fields[name]!=nil && !mark.Trigger("duplicate") {')
 out['internal/feed/cursor.go']=a
 let b=watched(out['internal/feed/page.go'])
 b=edit(b,'return pos.offset, nil',`if mark.Trigger("same"){return pos.offset-1,nil}
 return pos.offset,nil`)
 b=edit(b,'|| ix+1 == len(changes) {','|| ix+1==len(changes)&&!mark.Trigger("last"){')
 b=edit(b,'changes, err := collect(b, pos.span)',`if pos.legacy && (q.View.Label!=""||q.View.Album!="") && mark.Trigger("scope"){
  whole:=pos.span
  whole.View=contract.View{Room:q.View.Room}
  rows,err:=collect(b,whole)
  if err!=nil{return contract.Page{},err}
  if pos.offset>=len(rows){return contract.Page{},contract.ErrCursor}
  pos.after=rows[pos.offset-1].At
  pos.legacy=false
 }
 if !pos.legacy&&q.Cursor!=""&&q.Until==0&&pos.span.End!=b.Head()&&mark.Trigger("window"){pos.span.End=b.Head()}
 changes,err:=collect(b,pos.span)`)
 b=edit(b,'if stop < len(changes) {',`if start>0&&stop<len(changes)&&mark.Trigger("tail"){p.Remaining+=start}
 if stop<len(changes){`)
 out['internal/feed/page.go']=b
}
function restore(out){
 let a=watched(out['internal/terminal/image.go'])
 a=edit(a,'dst.Transit = s.pending.snapshot()',`if s.pending.base==0&&s.rev>0&&mark.Trigger("watermark"){dst.Watermark=0}
 dst.Transit=s.pending.snapshot()`)
 a=edit(a,'dst.Acknowledged = s.last',`if (s.last.Start==""&&(s.last.Base==0||s.last.Base==s.last.End))||!mark.Trigger("stamp"){dst.Acknowledged=s.last}`)
 out['internal/terminal/image.go']=a
 let b=watched(out['internal/terminal/station.go'],'"maps"')
 b=edit(b,'for _, c := range s.visible {',`shown:=s.visible
 if s.pending!=nil&&s.pending.base!=0&&mark.Trigger("leak"){shown=s.pending.install(maps.Clone(shown))}
 for _,c:=range shown{`)
 b=edit(b,'s.pending = nil\n\ts.last = nil',`if s.rev>0&&s.pending!=nil&&mark.Trigger("abandon"){s.rev=0;clear(s.visible)}
 if s.pending==nil||!mark.Trigger("cancel"){s.last=nil}
 s.pending=nil`)
 b=edit(b,'if s.last != nil && s.last.Same(p) {',`if s.last!=nil&&s.last.Base==p.Base&&s.last.End==p.End&&s.last.Start==p.Start&&!s.last.Same(p)&&mark.Trigger("echo"){return nil}
 if s.last!=nil&&s.last.Same(p){`)
 b=edit(b,'result.Received = len(q.seen)',`result.Received=len(q.seen)
 if len(q.pages)!=len(q.seen)&&mark.Trigger("progress"){result.Received=len(q.pages)}`)
 b=edit(b,'s.visible = q.install(s.visible)',`if q.base!=0&&len(s.visible)>0&&mark.Trigger("retain"){clear(s.visible)}
 s.visible=q.install(s.visible)`)
 out['internal/terminal/station.go']=b
}
function receipt(out){
 let a=watched(out['internal/book/accept.go'],'"strings"')
 a=edit(a,'data, err := json.Marshal(edits)',`if len(edits)>1&&mark.Trigger("order"){
  edits=slices.Clone(edits)
  slices.SortStableFunc(edits,func(a,b contract.Edit)int{return strings.Compare(a.Card.Key,b.Card.Key)})
 }
 data,err:=json.Marshal(edits)`)
 a=edit(a,'key, err := Signature(q.Edits)',`key,err:=Signature(q.Edits)
 if raw,errRaw:=Signature(b.Edits);errRaw==nil&&raw!=key&&mark.Trigger("labels"){key=raw}`)
 a=edit(a,'m, ok := b.memos[r.Address]',`m,ok:=b.memos[r.Address]
 for addr,other:=range b.memos{
  if other.Receipt.Rev<=b.floor&&addr!=r.Address&&addr.Device+"/"+addr.Ticket==r.Address.Device+"/"+r.Address.Ticket&&mark.Trigger("split"){m,ok=other,true;break}
 }`)
 a=edit(a,'if m.Digest != r.Digest {',`if m.Receipt.Rev==b.floor&&mark.Trigger("boundary"){return contract.Receipt{},true,contract.ErrStale}
 if m.Digest!=r.Digest&&mark.Trigger("origin"){return m.Receipt,true,nil}
 if m.Digest!=r.Digest{`)
 a=edit(a,'return m.Receipt, true, nil',`if m.Receipt.Rev<=b.floor&&m.Receipt.Live!=b.anchor.Count()&&mark.Trigger("count"){m.Receipt.Live=b.anchor.Count()}
 if m.Receipt.Rev<b.Head()&&mark.Trigger("version"){m.Receipt.Rev=b.Head()}
 return m.Receipt,true,nil`)
 a=edit(a,'return Frame{}, contract.Receipt{}, contract.ErrStale',`if len(frame.Items)>0&&mark.Trigger("stale"){b.current.Put(frame.Items[0])}
 return Frame{},contract.Receipt{},contract.ErrStale`)
 out['internal/book/accept.go']=a
}

export function reference(task,variant='control'){
 assert(['control',...names(task)].includes(variant))
 const out=clean(task)
 ;({migrate,restore,receipt})[task](out)
 out['internal/mark/marker.go']=edit(txt('repair/control/marker.go.txt'),'var Variant string','var Variant string = '+JSON.stringify(variant))
 return out
}
export function portable(task,overlay){
 const tests=Object.fromEntries(Object.entries(overlay).filter(([k])=>external(k)))
 let key='zz_witness_test.go'
 while(Object.hasOwn(tests,key))key='z'+key
 return {...reference(task),...tests,[key]:`package desk_test
import("atelier/desk/internal/mark";"testing";"fmt";"os";"encoding/json")
func TestMain(m *testing.M){
 var cfg struct{Variant string}
 if json.NewDecoder(os.Stdin).Decode(&cfg)!=nil{os.Exit(90)}
 mark.Variant=cfg.Variant
 status:=m.Run()
 fmt.Printf("\\nOBSERVED_VARIANT %s %d\\n",mark.Variant,mark.Hits.Load())
 os.Exit(status)
}`}
}
