// Offline verifier for the unmodified diagnostic-1 program and its saved output.
// The original in-memory result contains reason: undefined for valid builds.
// JSON omits exactly that optional property. Compare every stored byte too.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {folder} from './diagnostic/spec.mjs'
import {verifyAll} from './diagnostic/run.mjs'
import {sha} from './lib.mjs'

export function verifySummary(original,calculated){
 const saved=JSON.parse(original)
 const normalize=row=>{
  if(row.reason!==undefined)return row
  const copy={...row}
  delete copy.reason
  return copy
 }
 const expected={...calculated,controls:calculated.controls.map(normalize),rows:calculated.rows.map(normalize)}
 assert.deepStrictEqual(saved,expected,'a diagnostic field differs from its raw record')
 const serialized=Buffer.from(JSON.stringify(calculated,null,2)+'\n')
 assert(serialized.equals(original),'diagnostic summary bytes differ from recomputed JSON')
 return saved
}
export function checkDiagnostic(){
 const original=readFileSync(join(folder,'summary.json'))
 const result=verifySummary(original,verifyAll(false))
 assert.equal(result.controls.length,2)
 assert.equal(result.rows.length,114)
 assert.equal(result.containers,1740)
 return result
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const result=checkDiagnostic()
 console.log(result.rows.length,'independent submissions,',result.containers,'isolated executions including controls,',result.hash)
 console.log('Byte-identical summary SHA-256',sha(readFileSync(join(folder,'summary.json'))))
}
