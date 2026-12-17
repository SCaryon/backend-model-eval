import assert from 'node:assert/strict'
import {cases,txt,source} from '../lib.mjs'

const subst=(s,x,y)=>{
 const v=s.replace(x,y)
 assert.notEqual(v,s,'source anchor not found: '+x)
 return v
}
function change(t,dir,name){
 const code=source(t,'internal/'+dir+'/'+name+'.go')
 return subst(code,'import (','import (\n "atelier/'+t+'/internal/mark"')
}
function fixedFolio(){
 const projection=subst(change('folio','shelf','projection'),/func \(p \*Projection\) included[\s\S]+?\n}\n/,txt('control/folio.inc'))
 const key=subst(source('folio','internal/reader/cache.go'),'type key struct {','type key struct {\n generation int')
 let service=change('folio','reader','service')
 service=subst(service,'k := key{','k := key{generation:v.Head(),')
 service=subst(service,/if cached, ok := s.cache.get\(k\); ok \{\s*return cached, nil\s*\}/,`if mark.Variant=="memo"{k.generation=0}
 if cached,ok:=s.cache.get(k);ok{
   if mark.Variant=="memo"{
    current:=shelf.For(q,v,p)
    if cached.Count!=current.Count(){mark.Trigger("memo")}
   }
   return cached,nil
 }`)
 service=subst(service,'return shelf.For(q, v, p).Download(), nil',`r:=shelf.For(q,v,p).Download()
 if p.Rev<v.Head()&&r.Count!=len(r.Items)&&mark.Trigger("export"){r.Count=len(r.Items)}
 return r,nil`)
 return {'internal/shelf/projection.go':projection,'internal/reader/cache.go':key,'internal/reader/service.go':service}
}
function fixedStream(){
 const t='stream'
 const registry=subst(subst(source(t,'internal/routes/registry.go'),'type Directory struct {','type Directory struct {\n retiring map[*Binding]bool'),'return &Directory{','return &Directory{\n retiring:make(map[*Binding]bool),')
 const binding=subst(change(t,'routes','binding'),/func \(s \*Binding\) Stop[\s\S]+/,txt('control/binding.inc'))
 const shutdown=subst(change(t,'routes','shutdown'),/func \(d \*Directory\) Close[\s\S]+/,txt('control/shutdown.inc'))
 const engine=subst(change(t,'delivery','engine'),'e.tasks.Seal()',`if e.tasks.Seal()&&mark.Trigger("cancel"){return}
 e.release()`)
 let queue=change(t,'spool','queue')
 queue=subst(queue,/func \(q \*Queue\) Seal\(\) \{[\s\S]+/,`func(q *Queue)Seal()bool{
 q.mu.Lock()
 defer q.mu.Unlock()
 if !q.sealed{
  q.sealed=true
  for q.waiting.size>0{
   next:=q.waiting.pop(nil)
   q.tally.canceled++
   if mark.Trigger("pending"){next.Future.Resolve(nil)}else{next.Future.Resolve(contract.ErrStopped)}
  }
  q.signal()
 }
 return len(q.active)>0
}`)
 const totals=subst(source(t,'internal/spool/totals.go'),'if err == nil {',`if q.sealed{
  err=contract.ErrStopped
  q.tally.canceled++
 }else if err==nil{`)
 return {'internal/routes/registry.go':registry,'internal/routes/binding.go':binding,'internal/routes/shutdown.go':shutdown,
  'internal/delivery/engine.go':engine,'internal/spool/queue.go':queue,'internal/spool/totals.go':totals}
}
export function reference(task,variant='control'){
 assert(cases(task).includes(variant))
 const changed=task==='folio'?fixedFolio():fixedStream()
 return {...changed,'internal/mark/marker.go':txt('control/marker.go.txt').replace('var Variant string','var Variant string = '+JSON.stringify(variant))}
}
export function fixture(task){
 return {'scenario_test.go':txt('control/'+task+'_test.go.txt')}
}
// Run the exact same external tests on one known-good and four faulty variants.
export function instrument(task,tests){
 const hook=`package ${task}_test
import("atelier/${task}/internal/mark";"testing";"fmt";"os";"encoding/json")
func TestMain(m *testing.M){
 var config struct{Variant string}
 if json.NewDecoder(os.Stdin).Decode(&config)!=nil{os.Exit(90)}
 mark.Variant=config.Variant
 status:=m.Run()
 fmt.Printf("\\nOBSERVED_VARIANT %s %d\\n",mark.Variant,mark.Hits.Load())
 os.Exit(status)
}`
 let name='zz_witness_test.go'
 while(Object.hasOwn(tests,name))name='z'+name
 return {...reference(task),...tests,[name]:hook}
}
