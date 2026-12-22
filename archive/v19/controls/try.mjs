import {probe} from '../runner/box.mjs'
import {base} from '../catalog.mjs'
import {write} from '../../field/lib.mjs'
for(const t of process.argv.slice(2)){
 for(const side of ['after','before']){
  console.log(t,side,new Date().toISOString())
  const x=probe(t,side,{},true,false)
  write(base+'/tmp/'+t+'-'+side+'.json',x,true)
  if(x.image.error)console.log(x.image.error.slice(-840))
  for(const r of x.results)console.log(r.code,(r.stdout+r.stderr).split('\n').filter(l=>/FAIL|panic|\.go:|does not exist/.test(l)).slice(0,10).join('\n').slice(0,750))
 }
}
