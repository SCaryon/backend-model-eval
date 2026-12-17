import assert from 'node:assert/strict'
import {txt,base} from '../common.mjs'
import {external} from '../../repair/lib.mjs'

export const variants={
 batch:'同批中较旧的操作被接受',
 history:'整理存盘丢失已删除键的代数',
 delta:'离开展区后又改写移除位置',
 page:'跨页跳过同一批的后续作品',
 bridge:'旧续页混入后来提交的编辑',
 terminal:'重启后不认已经接收的尾页'
}
export const cases=['control',...Object.keys(variants)]
const replace=(s,anchor,replacement)=>{
 const result=s.replace(anchor,replacement)
 assert.notEqual(s,result,'unmatched '+String(anchor))
 return result
}
const source=p=>replace(txt(base('desk')+'/internal/'+p+'.go'),'import (','import (\n "atelier/desk/internal/mark"')
export function reference(variant='control'){
 assert(cases.includes(variant))
 let accept=source('book/accept')
 accept=replace(accept,'item := catalog.Record{At:',`if ok&&edit.Card.Gen<=prior.Card.Gen&&!mark.Trigger("batch"){
 return Frame{},contract.Receipt{},contract.ErrStale
 }
 item := catalog.Record{At:`)
 const room=replace(source('bundle/room'),'if row.Deleted {','if row.Deleted && mark.Trigger("history") {')
 const selection=replace(source('feed/selection'),'t.changed[k] = contract.Change{At:',`if prior,ok:=t.changed[k];ok&&prior.Erase&&!mark.Trigger("delta"){return}
 t.changed[k] = contract.Change{At:`)
 let page=replace(source('feed/page'),/ix := sort\.Search\([\s\S]+?return ix, nil/,`ix:=sort.Search(len(changes),func(i int)bool{return !changes[i].At.Less(pos.after)})
 if ix>=len(changes)||changes[ix].At!=pos.after||ix+1==len(changes){return 0,contract.ErrCursor}
 ix++
 if changes[ix].At.Rev==pos.after.Rev && mark.Trigger("page"){
 for ix<len(changes)&&changes[ix].At.Rev==pos.after.Rev{ix++}
 }
 return ix,nil`)
 page=replace(page,'if pos.legacy && q.Until == 0 {','if pos.legacy && q.Until == 0 && pos.span.End!=b.Head() && mark.Trigger("bridge") {')
 const image=replace(source('terminal/image'),'dst.Transit = s.pending.snapshot()',`dst.Transit=s.pending.snapshot()
 }else if s.last!=nil{
 p:=s.last
 if (p.Start==""&&(p.Base==0||p.Base==p.End))||!mark.Trigger("terminal"){dst.Acknowledged=p}`)
 return {'internal/book/accept.go':accept,'internal/bundle/room.go':room,'internal/feed/selection.go':selection,'internal/feed/page.go':page,
 'internal/terminal/image.go':image,'internal/mark/marker.go':replace(txt('repair/control/marker.go.txt'),'var Variant string','var Variant string = '+JSON.stringify(variant))}
}
export const fixture=()=>({'acceptance_test.go':txt('lab/business/fixture.go.txt')})
export function instrument(overlay){
 const tests=Object.fromEntries(Object.entries(overlay).filter(([path])=>external(path)))
 let name='zz_witness_test.go'
 while(Object.hasOwn(tests,name))name='z'+name
 return {...reference(),...tests,[name]:`package desk_test
import("atelier/desk/internal/mark";"testing";"fmt";"os";"encoding/json")
func TestMain(m *testing.M){
 var config struct{Variant string}
 if json.NewDecoder(os.Stdin).Decode(&config)!=nil{os.Exit(90)}
 mark.Variant=config.Variant
 status:=m.Run()
 fmt.Printf("\\nOBSERVED_VARIANT %s %d\\n",mark.Variant,mark.Hits.Load())
 os.Exit(status)
}`}
}
