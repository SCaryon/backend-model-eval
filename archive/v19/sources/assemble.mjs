// Materialize only the relevant packages. Never expose a PR patch or a .git tree.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {base,tasks,catalog,pathFor,pins,packages} from '../catalog.mjs'
import {tree,hash,hashes,read} from '../../field/lib.mjs'
const txt=f=>fs.readFileSync(f,'utf8')
const write=(f,b)=>{fs.mkdirSync(dirname(f),{recursive:true});fs.writeFileSync(f,b,{flag:'wx'})}
const replace=(src,anchor,change)=>{assert(src.includes(anchor),anchor);return src.replace(anchor,change)}
export function assemble(t,side,out){
 assert(tasks.includes(t)&&['before','after'].includes(side))
 const origin=join(base,'source',t)
 const pin=read(origin+'/pin.json')
 for(const k of ['repo','id','before','after'])assert.equal(pin[k],pins[t][k])
 const location=(file,ref)=>join(origin,ref||side,file)
 const copy=(file,target=file,ref,fn)=>{const p=location(file,ref);write(join(out,target),fn?fn(txt(p)):fs.readFileSync(p))}
 const set=(p,b)=>write(join(out,p),b)
 const folder=catalog[t][2]
 const snap=(p,ref=side)=>txt(location(p,ref))
 const go=(mod,vendor=false)=>{
  const dependencies=vendor?txt('v19/sources/go.mod.txt').split('go 1.24.0')[1]:'\n'
  set('go.mod','module '+mod+'\n\ngo 1.24.0'+dependencies)
  if(vendor){
   set('go.sum',txt('v19/sources/go.sum.txt'))
   fs.cpSync(base+'/deps/third/vendor',join(out,'vendor'),{recursive:true})
  }
 }
 copy('LICENSE')
 if(t==='im3'){
  for(const file of tree(join(origin,side))){
   if(!/^(go\.(mod|sum)|(?:pkg|internal|sdk_struct|wasm|open_im_sdk_callback|version)\/.*\.go)$/.test(file)||file.endsWith('_test.go'))continue
   copy(file)
  }
  fs.cpSync(base+'/deps/im/vendor',join(out,'vendor'),{recursive:true})
  set(folder+'/receipt_fixture_test.go',txt('v19/fixtures/receipt.go.txt'))
 }else if(t==='im4'){
  go('github.com/oragono/oragono')
  for(const k of ['text','crypto'])copy('irc/utils/'+k+'.go')
  const f=folder+'/history.go'
  let src=snap(f)
  if(side==='before'){
   // Mechanical API migration only. The fixed-size backing algorithm is unmodified.
   src=replace(src,'enabled uint32','enabled uint32\n nowFunc func() time.Time')
   src=replace(src,'NewHistoryBuffer(size int)','NewHistoryBuffer(size int, window time.Duration)')
   src=replace(src,'result.Initialize(size)','result.Initialize(size, window)')
   src=replace(src,'Initialize(size int) {','Initialize(size int, window time.Duration) {\n hist.nowFunc=time.Now')
   src=replace(src,'Resize(size int)','Resize(size int, window time.Duration)')
  }
  set(f,src)
  const test=folder+'/history_test.go'
  set(test,snap(test,'before').replace(/(NewHistoryBuffer|\.Resize)\((\d+)\)/g,'$1($2, 0)'))
 }else if(t.startsWith('ord')){
  go('github.com/wolffseb/cli-cpms',true)
  if(t==='ord4')copy('internal/config/tznames.txt')
  for(const pkg of ['core','config','state','statetest','clocktest']){
   const dir='internal/'+pkg
   for(const name of tree(location(dir,'before'))){
    if(!name.endsWith('.go')||pkg!=='core'&&name.endsWith('_test.go'))continue
    const f=dir+'/'+name
    if(t==='ord3'&&name==='reservations_test.go'){
     // One pre-PR assertion explicitly requires the behavior changed by the work order.
     const s=snap(f,'before'),drop=s.split('\n').filter(l=>l.includes('"without reservationId, other tag"'))
     assert.equal(drop.length,1)
     set(f,s.replace(drop[0]+'\n',''))
    }else copy(f,f,name.endsWith('_test.go')?'before':side)
   }
  }
 }else if(t==='exp3'){
  go('github.com/kubeflow/hub',true)
  const dir='catalog/pkg/openapi/'
  for(const f of ['model_sort_order.go','model_order_by_field.go'])copy(dir+f)
  const src=snap(dir+'sortable.go')
  set(dir+'sortable.go',src.slice(0,src.indexOf('func (m CatalogModel)'))+'\ntype CatalogSource struct {Id,Name string}\n')
  const page=snap('internal/platform/db/scopes/paginate.go')
  set('internal/platform/db/scopes/cursor.go','package scopes\nimport ("encoding/base64";"fmt";"strings";"strconv")\n'+page.slice(page.indexOf('type Cursor struct'),page.indexOf('func CreateNextPageToken')))
  for(const pkg of packages(t)){
   copy(pkg+'/pagination.go')
   copy(pkg+'/pagination_test.go',pkg+'/pagination_test.go','before')
  }
 }else if(t==='exp4'){
  go('github.com/jherrma/caldav-server')
  const p=folder+'/backup_export.go'
  const lib='internal/domain/'
  copy('server/'+lib+'calendar/ical_util.go',lib+'calendar/ical_util.go')
  for(const k of ['calendar','addressbook'])set(lib+k+'/port.go',txt('v19/fixtures/'+k+'.go.txt'))
  copy('server/'+folder+'/types.go',folder+'/types.go')
  let src=snap('server/'+p)
  if(side==='before'){
   src=replace(src,'"bytes"','"bytes"\n "io"')
   src=replace(src,'Execute(ctx context.Context, userID uint)','buffered(ctx context.Context, userID uint)')
   src+='\n'+txt('v19/fixtures/export_shim.go.txt')
  }
  set(p,src)
  const original=snap('server/'+folder+'/backup_export_test.go','before')
  set(folder+'/backup_export_test.go',replace(original,'data, _, err := uc.Execute(context.Background(), 42)','var dst bytes.Buffer\n _,err := uc.Execute(context.Background(),42,&dst)\n data:=dst.Bytes()'))
 }
 set('TASK.md',txt('v19/briefs/'+t+'.md'))
 set('BOUNDS.md',txt('v19/briefs/BOUNDS.md'))
 return hashes(out)
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 for(const t of process.argv.slice(2))for(const side of ['before','after']){
  const dir=pathFor(t,side)
  assert(!fs.existsSync(dir),'use a fresh staging directory '+dir)
  const h=assemble(t,side,dir)
  console.log(t,side,Object.keys(h).length)
 }
}
