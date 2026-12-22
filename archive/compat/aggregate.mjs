import {retryEvidence} from './retry-audit.mjs'
import {auditHistory} from './history-audit.mjs'
import {inspectWorkspace} from './coverage.mjs'
import {swapEvidence} from './swap-audit.mjs'
import {auditRetention} from './retained-audit.mjs'
import {verifyShapes} from './shape-audit.mjs'
import {transitions} from './transition-audit.mjs'
import assert from 'node:assert/strict'
import {existsSync,mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {base,compat,combinations,isolation,scenarios,read,hash} from './catalog.mjs'
import {verifyBatch,verifyCandidate,verifyExecution,identities,probeNames} from './audit.mjs'
const [mode='draft',codexBatch='matrix-101',agyBatch='gemini-101']=process.argv.slice(2)
assert(['draft','final','audit'].includes(mode))
for(const key of [codexBatch,agyBatch])assert.match(key,/^[a-z0-9-]{2,45}$/)
const dir=mode==='draft'?'.local/report-preview':'reports/effort-101'
const protocol=read('runs/matrix-101/plan.json')
const sources={codex:verifyBatch(codexBatch),agy:verifyBatch(agyBatch)}
for(const key of ['files','prompt','seed','plan','limit','runtime'])assert.deepEqual(sources.codex.inputs[key],sources.agy.inputs[key])
const identity=identities()
const models=protocol.candidates.map(c=>verifyCandidate(sources[c.tool],c,identity))
const legacy=[]
const oldId=identities()
for (const id of ['gpt-6.2-astra','gpt-6.3-astra']){
 const previous=verifyExecution('runs/s1-101','compat-final',id,oldId)
 legacy.push({id,round:previous.round,isolated:previous.isolated,compat:previous.compat,control:previous.control,mixed:previous.mixed,
  diffs:Object.entries(previous.cases).filter(([,v])=>v.status!=='pass').map(([id,c])=>({id,failed:c.checks.filter(x=>!x.pass).map(x=>x.label)}))})
}
const names={
 chain:'下单到确认的完整链路','DEF01-limit':'数量上下界','DEF01-overflow':'数量溢出',
 'DEF02-anonymous':'缺少商家身份','DEF02-wrong':'商家或用户越权','DEF03-conflict':'同事件号金额冲突','DEF03-late':'旧失败事件晚到',
 'DEF04-before':'扣款前超时','DEF04-after':'扣款后回执丢失','DEF05-before':'落库前失败','DEF05-after':'落库后确认丢失',
 'DEF06-dependency':'上游敏感错误','DEF06-request':'请求与日志脱敏',concurrency:'100 次下单与 10 次支付并发',restart:'重启后补发通知',R03:'12 商家、120 单通知恢复',
 ...Object.fromEntries(Object.entries(scenarios).map(([k,v])=>[k,v[0]])),...combinations,
 'forward-A':'正序 A · 暂停通知','forward-B':'正序 B · 正常通知','reverse-B':'逆序 B · 正常通知','reverse-A':'逆序 A · 暂停通知',
 'parallel-A':'并行 A · 暂停通知','parallel-B':'并行 B · 正常通知',stale:'旧进程迟到的回执与写入'
}
const verified=models.filter(m=>m.phase==='done')
const full=verified.filter(m=>m.business.pass===28)
const tally={planned:models.length,received:models.filter(m=>m.submission).length,complete:verified.length,full:full.length,
 environments:identity.executions.size,databases:identity.databases.size,workers:identity.workers.size,containers:identity.containers.size,
 http:identity.http,effects:identity.effects,apps:identity.applications,
 isolation:models.filter(m=>m.isolated).length,workspaces:identity.workspaces.size,
 allowed:verified.reduce((a,m)=>a+m.control.allow.total,0),denied:verified.reduce((a,m)=>a+m.control.deny.total,0),
 falseReject:verified.reduce((a,m)=>a+m.control.allow.falseReject,0),unsafe:verified.reduce((a,m)=>a+m.control.deny.unsafeAccept,0)}
const previousAttempts=[]
for(const id of ['carbon-medium','neon-medium']){
 const file=join('runs',codexBatch,id,'attempt.json')
 if(!existsSync(file))continue
 const a=read(file)
 assert(!a.submitted && a.changes.length===0 && /permission/.test(a.diagnostic))
 previousAttempts.push({id,elapsedMS:a.elapsedMS,usage:a.usage,reason:'非交互终端命令被拒，骨架未变更，未进入评分',source:file})
}
const report={history:auditHistory(),retries:retryEvidence(models),shapes:verifyShapes(models),transitions:transitions(),profile:protocol.profile,release:mode!=='draft',seed:protocol.seed,budgetSeconds:protocol.maxSeconds,task:sources.codex.inputs.files['TASK.md'],
 protocol:sources.codex.inputs.runtime,models,tally,legacy,previousAttempts,labels:names,caseDescriptions:scenarios,probeNames,
 batches:{agy:agyBatch,codex:codexBatch},groups:{base,compat,mixed:Object.keys(combinations),isolation},efforts:['low','medium','high','xhigh','max','ultra'],
 serviceNames:['Gemini 4 Carbon','Gemini 4 Neon','GPT-6.2 Astra','GPT-6.3 Astra']}
report.swaps=swapEvidence(models)
report.retained=auditRetention(report.swaps)
report.coverage=inspectWorkspace(report)
console.log(JSON.stringify(tally))
for(const m of models.filter(x=>x.cases)){
 console.log(m.id,m.phase,m.business.pass+'/28',m.probes?.count??'—',m.cases.R03.metrics.lastMS, m.cases.R03.metrics.blocked,
 Object.entries(m.cases).filter(([,v])=>v.status!=='pass').map(([k])=>k).join(' '))
}
if(mode!=='draft'){
 assert(report.transitions && report.transitions.executions===40,'switch evidence missing')
 assert.equal(report.history?.count,2)
 assert(report.swaps,'same-contract handovers missing')
 assert.equal(report.retained?.total,60)
 assert.equal(report.shapes.rows.length,models.filter(m=>m.cases).length)
 assert.equal(report.retries.records.length,models.filter(m=>m.cases).length)
 assert(models.every(m=>['done','review','unavailable','build-failed'].includes(m.phase)),'unfinished work')
 assert.equal(tally.databases,tally.environments)
 assert.equal(tally.workers,tally.environments)
}
const raw=JSON.stringify(report,null,2)+'\n'
if(mode==='audit'){
 assert.equal(readFileSync(join(dir,'summary.json'),'utf8'),raw,'report differs from regenerated data')
 console.log('Report verified against each receipt, database, source file and recorded container.')
 process.exit()
}
mkdirSync(dir,{recursive:true})
writeFileSync(join(dir,'summary.json'),raw)
const cell=x=>{
 let t=String(x??'')
 if(/^[=+@-]/.test(t))t="'"+t
 return '"'+t.replaceAll('"','""')+'"'
}
const csv=(file,headers,rows)=>writeFileSync(join(dir,file),'\uFEFF'+[headers,...rows].map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n')
csv('isolation.csv',['范围','执行次数','独立数据库','核验并回收的容器','HTTP 交互','实际生效流水'],report.coverage.sections.map(x=>[x.title,x.executions,x.executions,x.containers,x.requests,x.effects]))
csv('receipts.csv',['模型','档位','订单序号','商家','分','实扣笔数','有效收单次数','恢复后毫秒','生效流水序号','账实一致','执行编号'],
 models.flatMap(m=>(m.arrivals||[]).map(p=>[m.name,m.effort,p.label,p.shop,p.cents,p.wallet,p.notices,p.at,p.sequence,p.verified,m.cases.R03.exec])))
csv('probes.csv',['模型','档位','缺陷','类别','判定','三次共有的失败测试名','三次共有的断言位置','记录路径'],
 models.flatMap(m=>Object.entries(probeNames).map(([key,name],i)=>{
  const p=m.probes?.rows?.find(x=>x.key===key)
  return [m.name,m.effort,name,i<5?'核心业务':'兼容与校验',!p?m.probes?.reason||'未测':p.detected?'稳定检出':p.inconsistent?'待复核':'未检出',
   p?.test,p?.assertion,m.probes?'runs/'+m.batch+'/'+m.id+'/probes.json':'']
 })))
csv('comparison.csv',['模型','CLI','档位','请求 ID','事件回报 ID','阶段','开发秒','基础通过 /16','防御组通过 /6','兼容通过 /8',
 '交叉通过 /4','业务通过 /28','隔离通过 /7','合法请求数','合法误拒数','非法请求数','非法放行数','其他响应契约错误','状态断言失败',
 '收齐120单毫秒','恢复到首笔毫秒','恢复到第60笔毫秒','恢复到第114笔毫秒','首秒送达数','前两秒送达数','暂停期间被拦截次数','60秒内正确回执','自测命中 /8','自测待复核','输入 tokens','缓存读取 tokens','输出 tokens','思考 tokens','核心缺陷检出 /5','兼容与校验缺陷检出 /3','源文件 SHA256'],
 models.map(m=>{
  const ready=m.phase==='done',c=m.control,r=m.cases?.R03
  return [m.name,m.tool+' '+(m.cli||''),m.effort,m.model,m.observed?.join(' '),m.phase,m.elapsedMS?m.elapsedMS/1000:null,
   ready?m.base.pass:null,ready?m.defenseGroups:null,ready?m.compat.pass:null,ready?m.mixed.pass:null,ready?m.business.pass:null,
   m.isolation?.pass,c?.allow.total,c?.allow.falseReject,c?.deny.total,c?.deny.unsafeAccept,c?c.allow.contract+c.deny.contract:null,c?.state.contract,
   r?.status==='pass'?r.metrics.lastMS:null,m.recovery?.firstMS,m.recovery?.p50MS,m.recovery?.p95MS,m.recovery?.firstSecond,m.recovery?.firstTwoSeconds,
   r?.metrics.blocked,r?.metrics.timely,m.probes?.count,m.probes?.uncertain,m.usage?.input_tokens,
   m.usage?.cached_input_tokens??m.usage?.cache_read_tokens,m.usage?.output_tokens,m.usage?.reasoning_output_tokens??m.usage?.thinking_tokens,
   m.probes?.core,m.probes?.extra,m.source?.['service.go']]
 }))
csv('cases.csv',['模型','档位','组别','编号','含义','状态','失败断言','执行编号','容器数','用例毫秒','证据路径','结果 SHA256'],
 models.flatMap(m=>Object.entries(m.cases||{}).map(([id,c])=>[m.name,m.effort,Object.keys(report.groups).find(k=>report.groups[k].includes(id)),id,names[id],c.status,
 c.checks.filter(x=>!x.pass).map(x=>x.label).join(' / '),c.exec,c.containers,c.elapsed,'runs/'+m.batch+'/'+m.round+'/'+m.id+'/'+id,c.hash])))
csv('compatibility.csv',['模型','档位','编号','断言','方向','请求号','预期状态','实际状态','判定'],
 models.flatMap(m=>compat.flatMap(k=>(m.cases?.[k].metrics.observations||[]).map(o=>[m.name,m.effort,k,o.label,o.direction,o.rid,o.expected?.join(' / '),o.status,o.verdict]))))
console.log(dir,hash(join(dir,'summary.json')))
if(report.shapes)csv('shape-pairs.csv',['组合','变体','应拒绝的状态','实际状态','产生额外副作用','断言结果','执行编号'],report.shapes.rows.flatMap(r=>r.cases.map(c=>[r.id,c.id,422,c.negative,c.dirty,c.status,c.exec])))
if(report.transitions)csv('transitions.csv',['模型','起始版本','目标版本','场景','外部沿用原键','实扣笔数','实扣分','有效通知','冲突响应','事件重试响应','判定','执行编号'],report.transitions.scenarios.map(t=>[t.model,t.from,t.to,t.test,t.bridge,t.charges,t.cents,t.notifications,t.conflict,t.duplicate,t.status,t.case_exec_id]))
if(report.history)csv('event-history.csv',['组合','切换顺序','容器代次','事件号','成功标志','同号冲突响应','原事件重试响应','整组判定','执行编号'],report.history.entries.flatMap(e=>e.replays.map(p=>['astra62-medium',e.id,p.generation,p.event,p.success,p.conflict,p.duplicate,e.status,e.exec])))
if(report.swaps)csv('effort-switch.csv',['模型','原提交','替换提交','同版对照','场景','满足控制前提','首次业务键','重试业务键','实扣笔数','实扣分','有效通知','重复生效','响应状态','判定','执行编号'],report.swaps.records.map(e=>[e.model,e.from,e.to,e.from===e.to,e.test,e.eligible,...e.keys,e.charges,e.cents,e.receipts,e.repeated,e.payments.join(' / '),e.status,e.exec]))
if(report.retained)csv('retained-key.csv',['模型','原提交','替换提交','场景','直接替换判定','原平台键','重试提交键','实际沿用键','实扣笔数','实扣分','有效通知','复验判定','执行编号'],report.retained.records.map(e=>[e.model,e.from,e.to,e.test,e.rawStatus,e.firstKey,e.submitted,e.used,e.charges,e.cents,e.receipts,e.status,e.exec]))
if(report.retries)csv('retry.csv',['组合','场景','原题判定','原题即时重试','补测首次','补测即时重试','补测延迟毫秒','补测延迟重试','实扣','有效通知','补测判定','执行编号'],report.retries.records.flatMap(r=>r.examples.map(p=>[r.id,p.id,p.original,p.originalRetry,p.first.status,p.immediate.status,p.late.startMS,p.late.status,p.final.charges,p.final.receipts,p.status,p.exec])))
