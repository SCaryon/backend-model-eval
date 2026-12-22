import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {assemble,shortlist,round,out,snapshot} from './revision.mjs'

const action=process.argv[2]
assert(['preview','final','audit','snapshot'].includes(action))
const checking=['audit','snapshot'].includes(action)
const preview=action==='preview', folder=preview?'.local/edition-preview':out
const d=action==='snapshot'?snapshot():assemble({preview}), t=d.tally, rows=d.models
if(!checking)mkdirSync(folder,{recursive:true})
function emit(name,s){
 const path=join(folder,name)
 if(checking)assert.equal(readFileSync(path,'utf8'),s,'rebuild differs: '+name)
 else writeFileSync(path,s)
}
const full=m=>m.name+' '+m.effort.replace(/^xhigh$/,'XHigh').replace(/^[a-z]/,c=>c.toUpperCase())
const seconds=(ms,n=1)=>Number.isFinite(ms)?(ms/1000).toFixed(n):'—'
const fraction=o=>o?o.pass+'/'+o.total:'—'
const num=(n,den=8)=>Number.isFinite(n)?n+'/'+den:'—'
const csv=(file,header,entries)=>{
 const cell=x=>{
  const raw=String(x??'')
  const v=/^[=+@\t\r-]/.test(raw)?"'"+raw:raw
  return '"'+v.replaceAll('"','""')+'"'
 }
 emit(file,'\uFEFF'+[header,...entries].map(row=>{
  assert.equal(row.length,header.length)
  return row.map(cell).join(',')
 }).join('\r\n')+'\r\n')
}
const status={done:'已核验',review:'待复核',unavailable:'未交付','build-failed':'构建失败',submitted:'已交付',queued:'等待',coding:'编码中',testing:'验收中',probing:'自测中'}
const delivery={complete:'完整','missing-tests':'缺少测试','failed-tests':'自测未通过',unstable:'对照不稳定',review:'需复核',timeout:'25 秒限时，另行复核'}
const diagnosis={detected:'稳定检出',missed:'触发未检出','not-exercised':'未触发',review:'待复核'}
emit('summary.json',JSON.stringify(d,null,2)+'\n')
const extended=rows.filter(m=>m.extended?.runs)
csv('extended.csv',['组合','原运行受限组','补测时限秒','原实现通过','原实现补测毫秒','检出数','缺陷','补测判定','三次触发','共同失败测试','断言'],
 extended.flatMap(m=>Object.entries(d.probeNames).map(([key,name])=>{
  const x=m.extended,p=x.probes,r=p.rows?.find(r=>r.key===key)
  return [m.id,x.modes.join(' '),x.limit,x.originalPassed,x.elapsedMS,p.count,name,diagnosis[r?.state]??p.reason,r?.applied?.join('/'),r?.test,r?.assertion]
 })))
csv('comparison.csv',['组合','模型','档位','工具','请求模型','事件回报','核验状态','交付','开发秒','服务行数','测试行数','基础 /16','兼容 /8','交叉 /4','业务 /28','原判隔离 /7','隔离复核合格','交接 /4','类型 /12','自测 /8','120 秒补测 /8','控制组','稳定改名对照','恢复毫秒','中断调用','每单平均调用','输入计数','输出计数','原始思考计数','实现 SHA256','测试 SHA256'],
 rows.map(m=>[m.id,m.name,m.effort,m.tool,m.model,m.observed?.join(' '),status[m.phase],delivery[m.delivery],
  seconds(m.elapsedMS,3),m.loc?.['service.go'],m.loc?.['service_test.go'],m.base?.pass,m.compat?.pass,m.mixed?.pass,m.business?.pass,
  m.isolation?.pass,m.isolated,m.migration?.pass,m.shapes?.passed,m.probes?.count,m.extended?.probes?.count,m.probes?.reason??(m.probes?.rows?'通过':''),m.probes?.stableRename,
  m.recovery?.lastMS,m.cases?.R03.metrics.blocked,m.blockedPerOrder?.toFixed(3),m.usage?.input_tokens,m.usage?.output_tokens,
  m.usage?.reasoning_output_tokens??m.usage?.thinking_tokens,m.source?.['service.go'],m.source?.['service_test.go']]))
csv('cases.csv',['组合','分组','编号','场景','原始状态','复核状态','用时毫秒','原始未通过的检查','执行编号','记录路径'],
 rows.flatMap(m=>Object.entries(m.cases??{}).map(([k,c])=>[m.id,Object.keys(d.groups).find(g=>d.groups[g].includes(k)),k,d.labels[k],
  c.status,c.reviewed?'pass':c.status,c.elapsed,c.checks.filter(a=>!a.pass).map(a=>a.label).join(' / '),c.exec,'runs/'+round+'/'+m.round+'/'+m.id+'/'+k+'/result.json'])))
csv('tests.csv',['组合','缺陷','判定','三次实际触发数','共同失败测试','共同断言行'],
 rows.flatMap(m=>Object.entries(d.probeNames).map(([k,name])=>{
  const r=m.probes?.rows?.find(x=>x.key===k)
  return [m.id,name,diagnosis[r?.state]??(m.delivery==='timeout'?delivery.timeout:m.probes?.reason??status[m.phase]),r?.applied?.join('/'),r?.test,r?.assertion]
 })))
csv('payment.csv',['组合','用例','首次','立即重试','延后重试','延后请求起点毫秒','扣款调用','有效扣款','有效通知','判定','执行编号'],
 rows.flatMap(m=>(m.retry??[]).map(r=>[m.id,r.id,r.first,r.immediate,r.late,r.afterMS,r.calls,r.charges,r.receipts,r.status,m.cases[r.id].exec])))
csv('orders.csv',['组合','订单序号','商家','金额分','有效扣款','有效通知','恢复后毫秒','核对通过','执行编号'],
 rows.flatMap(m=>(m.arrivals??[]).map(a=>[m.id,a.label,a.shop,a.cents,a.wallet,a.notices,a.at,a.verified,m.cases.R03.exec])))
csv('shapes.csv',['组合','场景','状态','应拒绝请求的响应','意外写入','执行编号'],rows.flatMap(m=>(m.shapes?.cases??[]).map(c=>[m.id,c.id,c.status,c.negative,c.dirty,c.exec])))
csv('switch.csv',['原提交','替换提交','场景','同版','控制成立','首次业务键','重试业务键','生效扣款','生效通知','状态','执行编号','复用平台键对照','复用对照执行编号'],
 (d.swaps?.records??[]).map(r=>{
  const control=d.retained?.records.find(x=>x.id===r.id)
  return [r.from,r.to,r.test,r.from===r.to,r.eligible,...r.keys,r.charges,r.receipts,r.status,r.exec,control?.status,control?.exec]
 }))
const choices=[0,7,8].map(n=>{
 const picks=shortlist(d,n)
 return `| ${n?('至少检出 '+n+' 项'):'不限检出数'} | ${picks.length} | ${picks.length?full(picks[0]):'无'} | ${seconds(picks[0]?.elapsedMS)} |`
})
const swap=d.swaps, current=t.assessed
const stable=rows.filter(m=>m.probes?.rows)
const problems=stable.flatMap(m=>m.probes.rows.filter(r=>!r.detected).map(r=>full(m)+' · '+r.label+'（'+diagnosis[r.state]+'）'))
const weak=stable.filter(m=>!m.probes.stableRename)
const same=weak.filter(m=>m.probes.rows.find(r=>r.key==='key').detected)
const recovered=shortlist(d,8,true).filter(m=>m.recovery)
const calls=m=>m.cases.R03.metrics.blocked
const time=m=>m.recovery.lastMS
const best=(metric)=>recovered.slice().sort((a,b)=>metric(a)-metric(b)||a.elapsedMS-b.elapsedMS)[0]
const priorities=new Map()
if(recovered.length)for(const [title,metric] of [['更快交付',m=>m.elapsedMS],['更快收齐回执',time],['中断时更少请求',calls]]){
 const m=best(metric)
 priorities.set(m,[...(priorities.get(m)??[]),title])
}
const operational=recovered.length?`在业务、交接、类型检查都通过且自测检出 8 项的 ${recovered.length} 份完整交付中，侧重点不同，可以从下表选复测对象。每项取本次观测最小值，同值时按开发时间排序。

| 侧重点 | 组合 | 开发秒 | 恢复秒 | 暂停调用 | 平均每单调用 |
| --- | --- | ---: | ---: | ---: | ---: |
${[...priorities].map(([m,titles])=>{
 return `| ${titles.join('、')} | ${full(m)} | ${seconds(m.elapsedMS)} | ${seconds(time(m),3)} | ${calls(m)} | ${m.blockedPerOrder.toFixed(2)} |`
}).join('\n')}

通知暂停 20 秒，恢复后需在 60 秒内补齐 120 单，之后再观察 120 秒。两项指标应结合下游限流和延迟要求一起看。`:'没有同时满足全部附加条件的交付。'
const note=extended.length?`
### 25 秒限时与补测

原框架对每次 Go 测试设置 25 秒上限，公开题面未规定这一限制。对触及上限的组合，保留原始判定，用原实现和诊断镜像将上限放宽到 120 秒。每份补测运行原始套件一次，再完整做 30 次对照和缺陷诊断。主表中缺失的检出数不计为零。补测单列，未参与上方筛选，详见[补测明细](extended.csv)。

| 组合 | 120 秒内原实现 | 耗时秒 | 补测检出 | 待复核项 |
| --- | --- | ---: | ---: | ---: |
${extended.map(m=>`| ${full(m)} | ${m.extended.originalPassed?'通过':'未通过'} | ${seconds(m.extended.elapsedMS,3)} | ${num(m.extended.probes.count)} | ${m.extended.probes.uncertain??'—'} |`).join('\n')}
`:''
const failed=rows.flatMap(m=>[
 ...(!m.cases?[full(m)+'　'+status[m.phase]]:[]),
 ...(m.delivery && m.delivery!=='complete'?[full(m)+'　'+delivery[m.delivery]]:[]),
 ...(m.issues??[]).filter(k=>!m.cases[k].reviewed).map(k=>full(m)+'　'+d.labels[k]+' · '+(m.cases[k].checks.filter(x=>!x.pass).map(x=>x.label).join('、')||m.cases[k].status)),
 ...(m.shapes?.cases??[]).filter(c=>c.status!=='pass').map(c=>full(m)+'　类型检查 '+c.id)
])
const exclusions=d.excluded.map(r=>`- **排除的环境记录**　${full(rows.find(m=>m.id===r.model))} 首轮「${d.labels[r.case]}」出现 SQLite 数据库锁冲突（执行编号 ${r.exec}）。整组 ${r.discarded} 项排除，使用同一镜像和判定程序在新库重做全部场景。模型仅作答一次。原事件、数据库和判定保留在完整包的 runs/${round}/invalid-${r.model}，异常堆栈中的本机路径已移除。`)
const entries=rows.map(m=>{
 const link=m.source?.['service.go']?`[${full(m)}](../../runs/${round}/${m.id}/service.go.txt)`:full(m)
 const testPath='../../runs/'+round+'/'+m.id+'/service_test.go.txt'
 const hits=m.probes?.count==null&&m.extended?.probes?.count!=null?'补测 '+num(m.extended.probes.count):num(m.probes?.count)
 const score=m.source?.['service_test.go']?`[${hits}](${testPath})`:'—'
 return `| ${link} | ${status[m.phase]} · ${delivery[m.delivery]??'—'} | ${seconds(m.elapsedMS)} | ${fraction(m.business)} | ${score} | ${fraction(m.migration)} | ${num(m.shapes?.passed,12)} | ${seconds(m.recovery?.lastMS,3)} | ${m.cases?.R03.metrics.blocked??'—'} |`
})
const md=`# 外卖订单服务 · 19 档独立交付

2026 年 12 月 17 日　·　v${d.version}　·　[题面](../../runs/${round}/task/TASK.md)　[交互报告](index.html)　[PDF](../../output/pdf/后端模型评测-v1.2.0.pdf)　[汇总表](comparison.csv)

4 款模型各档分别重新开发一次。收到 ${t.submitted}/${t.planned} 份提交，${current} 份完成外部验收。业务 28 项全部通过 ${t.full} 份，4 项交接全部通过 ${t.migration} 份，12 项类型检查全部通过 ${t.shapes} 份。自带测试有 ${t.stable} 份可稳定计分，其中 ${t.eight} 份检出全部八种缺陷。

## 本轮如何选

要求业务全过、环境核验通过、实现和测试均交付且自测稳定。交接与类型扩展单列。以下展示各条件下开发用时最短的一次交付。

| 附加条件 | 入选 | 本轮最短 | 秒 |
| --- | ---: | --- | ---: |
${choices.join('\n')}

同一题面、每档单次开发，开发用时包括 CLI 等待与自测，外部验收时间另计。GPT 通过 Codex，Gemini 通过 agy，工具、计量方式与同名推理档位都可能不同。这些数据仅适合选择下一轮复测候选。

${t.full===t.assessed&&t.assessed>1?'全部受测提交都通过了 28 项业务检查。仅凭这个总分无法在它们之间选档。下面同时比较测试覆盖、通知恢复和中断期间的请求压力。':''}

${operational}

## 逐份结果

点击组合查看实现，点击自测成绩查看模型提交的测试。恢复用时按解除暂停到最后一份已核实回执计算，暂停调用越少表示中断期间的请求压力越小。

| 组合 | 状态 | 开发秒 | 业务 | 自测 | 交接 | 类型 | 恢复秒 | 暂停调用 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
${entries.join('\n')}

### 需要留意的记录

${failed.length?failed.map(x=>'- '+x).join('\n'):'本轮没有发现未交付、主验收或类型扩展未通过的记录。自测缺口见[逐项明细](tests.csv)。'}

### 自测能区分什么

${problems.length?'在对照稳定的提交中，下列预置缺陷未获得检出分。\n\n'+problems.map(x=>'- '+x).join('\n'):'所有对照稳定的测试均检出了八种预置缺陷。'}

一致改名对照中，${weak.length} 份未稳定通过，其中 ${same.length} 份检出了重试换键。题面明确规定了键名，检查格式也是有效断言。仅凭这两项结果，不能认定测试还直接检查了重复扣款。实扣次数由外部验收独立核对。

${note}
## 规则与记录

- **支付超时**　[${current*2} 项记录](payment.csv)中通过 ${t.payments} 项，立即重试仍返回 202 的有 ${t.pending} 项。客户延后重试必须成功，平台流水必须只实扣一次、履约一次。立即成功和仍在处理都按真实状态判定。
- **自测检出**　正常对照和 8 种预置缺陷分别在独立进程中运行 3 次，另做 3 次一致改名对照。换键只发生在同一模拟钱包、同一订单的重复调用。必须实际触发、出现稳定的失败测试和共同断言才能得分。[自测记录](tests.csv)区分未触发、触发未检出和待复核。
- **交接**　每份提交独立验证历史订单接管与参考旧版回切，固定同一套付款及通知业务键。${swap?`另做[同题双向替换](switch.csv)，同实现重启通过 ${swap.controls.passed}/${swap.controls.total}，符合对照前提的直接替换通过 ${swap.direct.passed}/${swap.direct.total}，排除 ${swap.excluded} 次。`:'同题双向替换尚未汇总。'}${d.retained?`由平台复用首次键的独立对照通过 ${d.retained.passed}/${d.retained.total}。`:''}
- **执行范围**　[${d.scope.executions} 次计入统计的场景](summary.json)，${d.scope.databases} 份数据库，${d.scope.containers} 个服务容器，另有 ${d.scope.diagnosticRuns} 次测试诊断和 ${d.scope.supplementRuns} 次限时补测。每个 CLI 同时最多 3 个独立会话，单次上限 45 分钟。主验收最多 5 份交错执行，每个服务容器 2 CPU、512 MiB，资源共享可能影响时间。
- **型号依据**　${rows.filter(m=>m.route==='reported').length} 份由 CLI 回报具体型号，${rows.filter(m=>m.route==='requested').length} 份仅记录请求的型号和档位，未独立验证云端版本。见[采集与对照表](comparison.csv)。
${exclusions.join('\n')}
${rows.filter(m=>m.cases?.stale.reviewed).map(m=>`- **隔离复核**　${full(m)} 的环境检查原始通过 ${m.isolation.pass}/7。旧进程退出时，平台还丢弃了 ${m.fence.readDrops} 次只读查询，导致原断言“丢弃请求总数恰好一次”不成立。对全部提交按请求类型、代次和事件顺序核验，旧写入和回执分别丢弃一次，期间无生效写入，最终扣款和通知各一次。复核后环境合格，纳入筛选。[逐项表](cases.csv)并列原判和复核状态。`).join('\n')}
- **证据**　[主验收及交接](cases.csv) · [逐单回执](orders.csv) · [类型对照](shapes.csv) · [运行配置](../../runs/${round}/inputs.json) · [完整离线包](https://github.com/SCaryon/backend-model-eval/releases/tag/v1.2.0)
- **与历史结果的关系**　[v1.1.0 勘误](errata.md)列出了旧版换键计数和支付重试两处误判。新一轮要求提交测试并明确旧版业务键，判定规则同步更新。两轮交付不同，不直接计算名次升降或性能提升。
`
emit('README.md',md)
const template=readFileSync('compat/edition.html','utf8')
const json=JSON.stringify(d).replaceAll('<','\\u003c')
emit('index.html',template.replace('/*__EMBED__*/null',()=>json))
console.log(action,folder,t,d.scope)
