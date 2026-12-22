import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {request,declaration,launchAnswer} from '../repo-triage/sandbox.mjs'
export {request,declaration}
export function sources(){
 const archive=fileURLToPath(new URL('starter.zip',import.meta.url))
 return [{key:'takeout',archive,fingerprint:JSON.parse(readFileSync(new URL('../bench/ten_tasks.json',import.meta.url),'utf8')).takeout.starterSha256}]
}
export function startSandboxAnswer(job,spawnClient){
 return launchAnswer(job,sources(),spawnClient,'请阅读 PRD.md 和 BOUNDS.md，直接在当前目录交付。开发阶段仅提供本地 Go 和离线依赖，数据库和 Redis 在交付后验收时提供。')
}
