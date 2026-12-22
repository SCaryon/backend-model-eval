// Materialize the final board from the sealed evidence, never from the live HTML.
import fs from 'node:fs'
import {join}from'node:path'
import assert from 'node:assert/strict'
import {read,hash,sha,main,digest}from'../runner/lib.mjs'
import {contract}from'../runner/contract.mjs'
import {grade}from'../runner/judge.mjs'
import {csv}from'../report/data.mjs'
import {snapshot,standings,board}from'./board.mjs'
import {files}from'./build.mjs'
import {dataset}from'./data.mjs'
import {scan}from'./extra.mjs'

export function history(dir,base){
 const path=join(dir,'history')
 const plan=read(join(path,'plan.json'))
 assert.equal(plan.jobs.length,12)
 for(const j of plan.jobs){
  assert(j.history&&j.effort==='medium')
  const log=join(path,'progress',j.anonymous+'.json')
  const loc=join(path,'submissions',j.id)
  const meta=read(join(loc,'attempt.json'))
  assert(meta.historic&&meta.job.model===j.model&&meta.job.task===j.task)
  assert.deepEqual(meta.frozen,read(join(loc,'patch/receipt.json')).frozen)
  const v=grade(contract(join(base,j.task)),join(loc,'patch'),join(path,'evidence',j.anonymous+'.json.gz'),'ready',true)
  assert.deepEqual(read(log),v)
 }
}
const mmss=ms=>ms===null?'':Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0')
const source=r=>r.history?'历史复验':r.vendor==='GPT'?'Codex':'agy'
const median=values=>{
 const s=values.slice().sort((a,b)=>a-b)
 return s.length?(s[Math.floor((s.length-1)/2)]+s[Math.floor(s.length/2)])/2:null
}
export function output(path){
 const gemini=dataset(join(path,'gemini')),gpt=dataset(join(path,'gpt'))
 assert.equal(gemini.all,90)
 assert.equal(gpt.all,42)
 assert.equal(gemini.ledger.length,64)
 const inputs=read(join(path,'gemini/plan.json')).inputs
 assert.deepEqual(inputs,read(join(path,'gpt/plan.json')).inputs)
 const materials=read(join(path,'gemini/local.json')).materials
 history(path,materials)
 for(const name of ['gpt','gemini'])scan(join(path,name),true)
 const d=snapshot(path,true)
 const records=[...gemini.rows,...gpt.rows]
 const phases=Object.fromEntries(records.map(r=>[r.anonymous,r.phase]))
 const end=Math.max(...d.rows.flatMap(r=>r.cells.map(x=>x.checked)))
 assert(Number.isFinite(end))
 d.at=new Date(end).toISOString()
 const result=standings(d.rows)
 assert.equal(result.length,24)
 assert.equal(new Set(result.map(r=>r.id)).size,24)
 const all=result.flatMap(r=>r.cells)
 assert.equal(new Set(all.map(c=>c.id)).size,144)
 assert(all.every(x=>x.checked&&x.start&&x.end))
 const matched=new Set()
 for(const r of result)if(!r.history)for(const x of r.cells){
  const rec=records.find(q=>q.anonymous===x.id)
  assert(rec.model===r.id&&rec.delivered===(x.s==='SYS'?null:x.s==='AC'))
  const file=join(path,r.vendor==='GPT'?'gpt':'gemini','submissions',rec.slot,'attempt.json')
  const m=read(file)
  for(const h of [m.sessionHash,m.workspaceHash])if(h){assert(!matched.has(h));matched.add(h)}
 }
 const total=r=>r.cells.filter(c=>c.s!=='SYS').length
 const label=r=>r.name+' '+r.effort+(r.history?'（复验）':'')
 const failed=all.filter(c=>!['AC','SYS'].includes(c.s))
 const missing=all.filter(c=>c.s==='SYS')
 const wins=result.filter(r=>r.solved===6)
 const totals=csv([['榜单名次','参赛档位','来源','通过','有效','缺失','正式尝试','AC 开发毫秒','AC 总时间',...d.tasks.map(t=>t.name)],...result.map(r=>[r.rank,label(r),source(r),r.solved,total(r),6-total(r),r.attempts,r.total,mmss(r.total),...r.cells.map(c=>c.s)])])
 const detail=csv([['请求型号','档位','来源','工单','结论','尝试','开发毫秒','开发阶段并发上限','主验收执行数','移植执行数','补充执行数','已识别产物','移植结论','详情','匿名号'],...result.flatMap(r=>r.cells.map((c,i)=>[r.id,r.effort,source(r),d.tasks[i].id,c.s,1,c.ms,phases[c.id]||'历史',c.rounds,c.transplant,c.extra,c.count,c.regression,c.reason,c.id]))])
 const report=[
  '# 后端工单总榜 · Gemini × GPT',
  '**'+result.length+' 个档位，'+all.length+' 份答卷，'+wins.length+' 个档位通过全部六题。** 全部工单中 '+(all.length-failed.length-missing.length)+' 份通过，'+failed.length+' 份需返工，'+missing.length+' 份工具或型号异常。',
  '[滚榜回放](index.html) · [逐份记录](cases.csv) · [合并榜单](standings.csv) · [补充说明](notes.md)',
  'Gemini 的四个单模型系列共有 15 档，每档每题一次。Codex 另跑 7 个早期 GPT 型号，每个只用 Medium。6.2 Astra 和 6.3 Astra 的 Medium 共 12 份来自已封存的历史代码，只按新规则复验。共 132 次新开发，未补考。',
  '## 同榜结果',
  'AC 多者优先。同 AC 数按通过题的总开发耗时从短到长排列。时长覆盖工具调用和模型自测，不含独立验收。显示到秒，同分按毫秒确定名次。历史记录和新一轮的等待条件不同，榜单顺序只描述这次比赛。',
  ['| 名次 | 参赛档位 | 通过 / 有效 | AC 总分秒 | '+d.tasks.map(t=>t.name).join(' | ')+' |','|---|---|---|---|---|---|---|---|---|---|',...result.map(r=>'| '+[r.rank,label(r),r.solved+'/'+total(r),mmss(r.total),...r.cells.map(c=>c.s)].join(' | ')+' |')].join('\n'),
  '每格一次正式尝试。AC 为通过，RULE 为提交不合规，WA 为有测试未通过，CE 为编译失败，RE 为资源限制，TLE 为超时，DNF 为未完成，SYS 为工具或型号异常。SYS 不参与有效配对。重复验收和补充复核不计为重新答题。',
  '## 哪些工单没有完整交付',
  result.flatMap(r=>r.cells.flatMap((c,i)=>c.s==='AC'?[]:['- **'+label(r)+' · '+d.tasks[i].name+'**　'+c.s+'　'+c.reason])).join('\n')||'所有提交通过。',
  '## 比较范围',
  '模型配置为 Gemini 在 agy 中的 15 个入口，以及 Codex 中的 Medium。Gemini '+gemini.verified+'/'+gemini.all+'、本轮 GPT '+gpt.verified+'/'+gpt.all+' 份有匹配的客户端回传。未回传的按请求档位分组。工具、并发和历史条件并不完全相同，尤其不宜用耗时断言不同厂商模型本体的速度。',
  '每题均来自公开合并记录的包级场景，数据为合成。两张预约题同源；每档每题只做一次。未评估整仓合并、线上影响或真实人工返工工时。旧版移植仅为诊断。计分前已冻结判据与 6 张工单，运行中按要求增至九路 Gemini 并行，逐份封存后即异步验收。计时分为 3、6、9 路及跨阶段批次，GPT 新开发单独三路。已封存提交未因失败而收到提示或重试。',
  '[按并发阶段的用时](timings.csv) · [Gemini 同题配对](gemini-pairs.csv) · [GPT Medium 配对](gpt-pairs.csv) · [汇总数据](data.json)'
 ].join('\n\n').replace('同源；每档','同源。每档')+'\n'
 const timing=[['参赛档位','来源','并发上限阶段','有效数','等待秒中位数']]
 for(const r of result){
  const groups=Object.groupBy(r.cells,c=>phases[c.id]||'历史')
  for(const [s,g]of Object.entries(groups)){
   const v=g.filter(c=>c.s!=='SYS')
   timing.push([label(r),source(r),s,v.length,median(v.map(c=>c.ms/1000))])
  }
 }
 const meta={...d,gemini,gpt}
 const html=board(d).replace('<p id="links"></p>','<p id="links"><a href="README.md">完整报告</a>　<a href="cases.csv">逐份记录</a>　<a href="notes.md">结论与限制</a></p>')
 const output={'index.html':html,'README.md':report,'data.json':JSON.stringify(meta,null,2)+'\n','cases.csv':detail,'standings.csv':totals,'timings.csv':csv(timing)}
 for(const [k,s]of [['gemini',gemini],['gpt',gpt]]){
  const tables=files(s)
  for(const name of ['trials.csv','pairs.csv','timing-pairs.csv'])output[k+'-'+name]=tables[name]
 }
 output['sha256.txt']=Object.entries(output).map(([k,s])=>sha(s)+'  '+k+'\n').join('')
 return output
}
if(main(import.meta)){
 const [path,dir,mode]=process.argv.slice(2)
 assert(['build','verify'].includes(mode))
 const x=output(path)
 if(mode==='build')fs.mkdirSync(dir,{recursive:true})
 for(const [k,v]of Object.entries(x)){
  const f=join(dir,k)
  if(mode==='build')fs.writeFileSync(f,v,{flag:'wx'})
  else assert.equal(hash(f),sha(v),k)
 }
 console.log('verified',Object.keys(x).length,'files')
}
