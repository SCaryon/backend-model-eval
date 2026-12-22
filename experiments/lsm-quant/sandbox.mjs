/** Isolated workspace launcher for lsm-quant (64MiB memory-capped persistent KV & range aggregation engine). */
import fs from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {request,declaration,launchAnswer} from '../repo-triage/sandbox.mjs'
export {request,declaration}
const here=fileURLToPath(new URL('.',import.meta.url))
export function sources(){
 const archive=join(here,'starter.zip')
 const meta=JSON.parse(fs.readFileSync(join(here,'manifest.json'),'utf8'))
 return [{key:'lsm-quant',archive,fingerprint:meta.starterSha256}]
}
export function startSandboxAnswer(job,spawnClient){
 return launchAnswer(job,sources(),spawnClient,'请阅读 TASK.md 与 BOUNDS.md，直接在当前目录实现并完成自测交付。')
}
