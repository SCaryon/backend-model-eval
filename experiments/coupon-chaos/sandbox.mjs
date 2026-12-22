/** Isolated workspace launcher for coupon-chaos (Issue #6). */
import fs from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {request,declaration,launchAnswer} from '../repo-triage/sandbox.mjs'
export {request,declaration}
const here=fileURLToPath(new URL('.',import.meta.url))
export function sources(){
 const archive=join(here,'starter.zip')
 const meta=JSON.parse(fs.readFileSync(join(here,'manifest.json'),'utf8'))
 return [{key:'coupon-chaos',archive,fingerprint:meta.starterSha256}]
}
export function startSandboxAnswer(job,spawnClient){
 return launchAnswer(job,sources(),spawnClient,'请阅读 PRD.md 和 BOUNDS.md，直接在当前目录交付。开发阶段仅提供本地 Go 和离线依赖，数据库和 Redis 在交付后验收时提供。')
}
