import {brief} from './print.mjs'
import fs from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {read} from './catalog.mjs'
const mode=process.argv[2]||'draft'
const folder=mode==='final'?'reports/effort-101':'.local/report-preview'
const data=read(join(folder,'summary.json')),load=file=>fs.readFileSync(file,'utf8')
const t=data.tally,done=data.models.filter(m=>m.phase==='done')
const short=m=>m.name.replace('Gemini 4 ','').replace(' Astra','')+' '+m.effort
const seconds=(ms,d=1)=>(ms/1000).toFixed(d)+' 秒'
const amount=x=>x.toLocaleString('zh-CN')
const fastest=done.filter(m=>m.business.pass===28).sort((a,b)=>a.elapsedMS-b.elapsedMS)[0]
const tests=done.filter(m=>m.probes?.count!=null && !m.probes?.uncertain).sort((a,b)=>b.probes.count-a.probes.count||a.elapsedMS-b.elapsedMS)
const recovery=done.filter(m=>m.cases.R03.status==='pass').map(m=>({m,...m.cases.R03.metrics})).sort((a,b)=>a.lastMS-b.lastMS)
const retry=[...recovery].sort((a,b)=>a.blocked-b.blocked)[0],speed=recovery[0]
const notes=[]
if(fastest)notes.push(['最快的完整交付','已通过全部 28 项的提交中，'+short(fastest)+' 用时 '+seconds(fastest.elapsedMS)+'。这里只比较本轮观察到的开发时间。'])
if(tests.length)notes.push(['自带测试的区分度','在 '+tests.length+' 份可稳定复核的自测中，'+short(tests[0])+' 检出 '+tests[0].probes.count+'/8 种预置缺陷。未提交测试的组合单列。'])
if(speed)notes.push(['通知恢复和重试负载',short(speed.m)+' 在 '+seconds(speed.lastMS,3)+' 内收齐 120 笔回执，暂停时尝试 '+amount(speed.blocked)+' 次。'+short(retry.m)+' 尝试 '+amount(retry.blocked)+' 次，收齐用时 '+seconds(retry.lastMS,3)+'。'])
data.notes=mode==='final'||fs.existsSync('compat/insights.json')?read('compat/insights.json'):notes
data.guidance=mode==='final'||fs.existsSync('compat/guidance.json')?read('compat/guidance.json'):data.serviceNames.map(name=>[name,'同模型各档从独立会话开始，记录交付耗时、稳定检出的预置缺陷、恢复回执耗时与暂停时的重试次数。各档各一份提交。'])
assert.equal(data.guidance.length,4)
assert.deepEqual(data.guidance.map(row=>row[0]),data.serviceNames)
if(mode==='final')assert.equal(data.notes.length,3)
const js=['overview.js','choice.mjs','compare.js','replay.js','switch.js','swaps.js','shape.js','method.js'].map(n=>load('compat/site/'+n).replace(/^export function eligibleModels/m,'function eligibleModels')).join('\n')
const replacements={PRINT:brief(data,load('compat/architecture.svg')),CSS:load('compat/site/style.css')+'\n'+load('compat/site/print.css'),SVG:load('compat/architecture.svg'),JS:js,DATA:JSON.stringify(data).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026')}
assert(!/<\/script\b/i.test(js))
const result=load('compat/site/page.html').replace(/@@([A-Z]+)@@/g,(_,key)=>replacements[key])
assert(!/@@[A-Z]+@@/.test(result))
fs.writeFileSync(join(folder,'index.html'),result)
console.log(join(folder,'index.html'),Buffer.byteLength(result),'bytes',t.complete,'completed')
