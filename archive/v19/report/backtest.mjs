import {spawnSync} from 'node:child_process'
import {probe,stage} from '../runner/box.mjs'
import {packages} from '../catalog.mjs'
import {hashes,sha,stamp} from '../../field/lib.mjs'

// BuildKit --quiet can omit the actual compiler diagnostic. For the optional
// transplant only, repeat the identical build with progress output to verify
// API incompatibility. Never convert an infrastructure error to a failed test.
export function transplant(task,files){
 try{return probe(task,'before',files,false,false)}
 catch(e){
  if(!/failed to solve: process .*go test .*exit code: [12]/.test(e.message))throw e
  const wd=stage(task,'before',files,false),start=stamp()
  const tree=sha(JSON.stringify(hashes(wd)))
  const targets=packages(task).map(s=>'./'+s).join(' ')
  const r=spawnSync('docker',['build','--network=none','--pull=false','--progress=plain','-f','v19/runner/Builder','--build-arg','TARGETS='+targets,wd],{timeout:420000,maxBuffer:4194304,encoding:'utf8'})
  if(r.error||r.status!==1)throw e
  const out=r.stdout+r.stderr
  const lines=out.split('\n').filter(s=>/_test\.go:\d+.*(?:undefined|unknown field|has no field|cannot use|not enough arguments|too many arguments|mismatched types|assignment mismatch)/.test(s))
  if(!lines.length)throw Error(out.slice(-2200))
  const error=lines.slice(0,15).join('\n')
  console.log('Incompatible transplant',task,error.slice(0,320))
  return {task,side:'before',exam:false,start,tree,image:{error},results:[],end:stamp()}
 }
}
