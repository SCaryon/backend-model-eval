import {read}from'../runner/lib.mjs'
import {validate as gemini}from'../runner/plan.mjs'
import {join}from'node:path'
import {validate as gpt}from'../medium/plan.mjs'
export function validate(dir){
 return read(join(dir,'plan.json')).provider==='codex'?gpt(dir):gemini(dir)
}
