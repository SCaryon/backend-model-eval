/** Isolated workspace launcher for csms-parking (Issue #7, 24k-line headless-csms evolution). */
import fs from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {request,declaration,launchAnswer} from '../repo-triage/sandbox.mjs'
export {request,declaration}
const here=fileURLToPath(new URL('.',import.meta.url))
export function sources(){
 const archive=join(here,'starter.zip')
 const meta=JSON.parse(fs.readFileSync(join(here,'manifest.json'),'utf8'))
 return [{key:'csms-parking',archive,fingerprint:meta.starterSha256}]
}
export function startSandboxAnswer(job,spawnClient){
 return launchAnswer(job,sources(),spawnClient,'请阅读 BOUNDS.md，在不破坏既有功能与历史测试的前提下直接在当前目录交付。')
}
