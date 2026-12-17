import assert from 'node:assert/strict'
import {txt,external,base} from '../common.mjs'
import {names} from './catalog.mjs'
import * as old from '../../workshop/business/reference.mjs'
const edit=(src,a,b)=>{
 assert.equal(src.split(a).length,2,'expected unique anchor '+a)
 return src.replace(a,b)
}
const read=k=>txt(base('undo')+'/internal/'+k+'.go')
const journal='internal/book/undo.go'
export function clean(t){
 if(t!=='undo')return old.clean(t)
 const files={[journal]:txt('undo/answer/undo.go.txt'),'internal/library/undo.go':txt('undo/answer/library.go.txt')}
 let h=edit(read('book/history'),'type Image struct {','type Image struct {\n Actions []Action')
 h=edit(h,'type Book struct {','type Book struct {\n actions []Action')
 files['internal/book/history.go']=edit(h,'return Image{Floor:','return Image{Actions:slices.Clone(b.actions),Floor:')
 files['internal/book/accept.go']=edit(read('book/accept'),'if result, known, err := b.receipt(q); known {',
  'if _,ok:=b.action(q.Address); ok {return contract.Receipt{},contract.ErrReused}\n if result, known, err := b.receipt(q); known {')
 files['internal/book/rebuild.go']=edit(read('book/rebuild'),'b := Empty()','b := Empty()\n b.actions=image.Actions')
 let r=edit(read('bundle/room'),'type archive struct {','type archive struct {\n Actions []book.Action `json:"Actions,omitempty"`')
 r=edit(r,'archive{Name: name,','archive{Actions:src.Actions,Name: name,')
 files['internal/bundle/room.go']=edit(r,'image := book.Image{Floor:', 'image := book.Image{Actions:a.Actions,Floor:')
 return files
}
// The second strategy fixes the generation in advance using the last edit
// for each key. It stores ready-to-publish inverses, not the old generations.
export function alternative(){
 const f=clean('undo')
 let s=edit(f[journal],'seen := map[string]bool{}',`last := map[string]uint64{}
 for _,x:=range q.Edits {last[x.Card.Key]=x.Card.Gen}
 seen:=map[string]bool{}`)
 s=edit(s,'a.Before = append(a.Before, e)','e.Card.Gen=last[k]+1\n a.Before = append(a.Before, e)')
 s=edit(s,'now.At.Rev != rev || now.Card.Gen == ^uint64(0)','now.At.Rev != rev || e.Card.Gen == 0')
 f[journal]=edit(s,'e.Card.Gen = now.Card.Gen + 1','')
 return f
}
export function reference(t,key='control'){
 assert(['control',...names(t)].includes(key))
 if(t!=='undo')return old.reference(t,key)
 const f=clean(t)
 let s=edit(f[journal],'import (','import (\n "atelier/desk/internal/mark"')
 s=edit(s,'return m.Receipt, nil',`if m.Receipt.Live!=b.current.Count()&&mark.Trigger("replay"){m.Receipt.Live=b.current.Count()}
 return m.Receipt,nil`)
 s=edit(s,'q := Request{Address: addr}',`if rev<=b.floor && mark.Trigger("trim"){return contract.Receipt{},contract.ErrGap}
 q:=Request{Address:addr}`)
 s=edit(s,'return contract.Receipt{}, contract.ErrStale',`if len(q.Edits)>0&&mark.Trigger("partial"){
   frame,_,_:=b.stage(q)
   b.current.Put(frame.Items[0])
 }
 return contract.Receipt{},contract.ErrStale`)
 s=edit(s,'var err error',`for _,x:=range b.current.Entries(){
   if x.At.Rev>rev&&!x.Deleted&&len(q.Edits)<64&&x.Card.Gen<^uint64(0)&&mark.Trigger("whole"){
    q.Edits=append(q.Edits,contract.Edit{Erase:true,Card:contract.Card{Key:x.Card.Key,Gen:x.Card.Gen+1}})
   }
 }
 var err error`)
 f[journal]=s
 f['internal/mark/marker.go']=edit(txt('repair/control/marker.go.txt'),'var Variant string','var Variant string = '+JSON.stringify(key))
 return f
}
export const fixture=t=>t==='undo'?{'checks_test.go':txt('undo/fixtures/checks.go.txt')}:old.fixture(t)
export function portable(t,overlay){
 const tests=Object.fromEntries(Object.entries(overlay).filter(([k])=>external(k)))
 let key='zz_witness_test.go'
 while(Object.hasOwn(tests,key))key='z'+key
 return {...reference(t),...tests,[key]:txt('workshop/relay/wrapper.go.txt')}
}
