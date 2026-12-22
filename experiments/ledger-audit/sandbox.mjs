/** Isolated workspace launcher for ledger-audit (3-way cutover financial reconciliation & in-flight SLA auditor). */
import fs from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {request,declaration,launchAnswer} from '../repo-triage/sandbox.mjs'
export {request,declaration}
const here=fileURLToPath(new URL('.',import.meta.url))
export function sources(){
 const archive=join(here,'starter.zip')
 const meta=JSON.parse(fs.readFileSync(join(here,'manifest.json'),'utf8'))
 return [{key:'ledger-audit',archive,fingerprint:meta.starterSha256}]
}
export function startSandboxAnswer(job,spawnClient){
 return launchAnswer(job,sources(),spawnClient,'\n\n请阅读 BOUNDS.md，仅使用 Go 标准库直接在当前目录完成实现与测试。\n')
}
