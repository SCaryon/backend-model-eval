/** Per-request policy for NEW benchmark sandboxes only. Importing this module
 * never starts a client and never writes a desktop or account setting. */
import fs from 'node:fs'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {request,declaration,launchAnswer} from '../repo-triage/sandbox.mjs'
export {request,declaration}
const here=fileURLToPath(new URL('.',import.meta.url))
const output=resolve(here,'../../output')
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'))
export function sources(){
 const root=join(output,'对账遗留代码对照')
 const {release,profiles}=read(join(root,'catalog.json'))
 assert.equal(release,'legacy-pair')
 assert.deepEqual(profiles.map(t=>t.key),['A','B'])
 return profiles.map(t=>({key:t.key,archive:join(root,t.starter),fingerprint:t.sha}))
}

export function startSandboxAnswer(job,spawnClient){
 return launchAnswer(job,sources(),spawnClient,'')
}
