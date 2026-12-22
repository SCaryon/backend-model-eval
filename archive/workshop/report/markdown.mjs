import {tag,root,report} from '../common.mjs'
import {assets,release,sourceLink,title,phaseName,probeLabels,dec,secondary,efforts} from './data.mjs'
import {narrative,illustration,exampleText,rate,sign,num,ratio} from './story.mjs'
import {glossary} from './csv.mjs'
const cell=x=>String(x??'—').replaceAll('|','\\|').replaceAll('\n',' ').replaceAll('<','&lt;')
const table=(head,rows)=>[head,head.map(()=>'---'),...rows].map(a=>'| '+a.map(cell).join(' | ')+' |').join('\n')
const downloads='[离线交互版]('+assets+'/dashboard-'+tag+'.html)　[PDF]('+assets+'/benchmark-'+tag+'.pdf)　[完整证据包与八张表]('+release+')'
const fmt=(a,b)=>a+' → '+b
const csvLinks=Object.entries(glossary).map(([k,v])=>'['+v+']('+k+'.csv)').join('　')
const mdDate=iso=>new Date(Date.parse(iso)+28800000).toISOString().slice(0,10)
const code=s=>'`'+s+'`'
const pilotTable=d=>table(['工单','投诉现场','主交付','完整交付','有效对照','八项全检出','相邻回退检出','决定'],d.work.map(w=>{
 const p=w.pilot
 return [w.title,p.complaint+'/12',p.primary+'/12',p.ready+'/12',p.valid+'/12',ratio(p.all,p.valid),ratio(p.near,p.adjacentMax),w.gate.expand?'扩至 19 档':'保留四档']
}))
export function abstract(d,s=narrative(d)){
 return [
 '## '+tag+' · 三张存量工单 · '+mdDate(d.finished),
 '**[看完整报告]('+report+'/README.md)**　'+downloads+'　[冻结规则](workshop/protocol.md)',
 '**原定完整交付 '+d.total.ready+'/'+d.total.n+'。** 先跑四档共 36 次，再为中断恢复追加 45 次。以下为首轮试跑的原始结果。'+s.quality,
 pilotTable(d),
 s.second+' '+s.direct+' [逐组比较]('+report+'/pairs.csv)',
 s.expansion+' '+s.expanded.more+' '+s.expanded.focus,
 '**中断恢复的移植工具干扰了子进程。** '+d.recovery.result+' '+d.recovery.matched+' [工具修正与复核](workshop/relay/README.md)',
 '本次使用本地合成的展览管理工单，真实调用模型开发并验收。每题每档只有三份独立提交，无法据此估算真实事故率。',
 '**换机续传有一套测试发现了参考实现的遗漏。** '+d.review.answer+' 四种异常输入都能拒收的有 '+d.review.byTier+' [补充复核与原判](workshop/recheck/README.md)',
 s.pairedReview.detail+' '+s.pairedReview.note,
 '从仓库运行 '+code('bash workshop/local.sh check')+'。在完整 ZIP 内运行 '+code('bash workshop/local.sh full')+' 可重新判定 '+num(d.totals.files)+' 份归档记录。两种方式都不调用模型。[复核说明](workshop/README.md)',
 '---'].join('\n\n')
}
function workOrder(w,z){
 const p=w.pilot,a=z.scene
 const outcome=table(['模型档位','批次','现场','主交付','完整交付','对照','检出中位','相邻中位','开发中位秒','输出中位','实现行','测试行'],w.tiers.map(t=>[
  t.label,phaseName(t.phase),t.complaint+'/3',t.primary+'/3',t.ready+'/3',t.valid+'/3',ratio(t.med.caught,8),ratio(t.med.adjacent,w.near),dec(t.med.seconds),num(t.med.output),num(t.med.lines),num(t.med.tests)
 ]))
 const v=table(['回退','类别','行为','稳定检出','未触发','触发未检出','待复核','对照异常或无结果'],w.variants.map(x=>[
  code(x.key),x.kind,x.name,ratio(x.pilot.caught,p.valid),x.pilot.untouched,x.pilot.missed,x.pilot.review,x.pilot.control+x.pilot.unavailable
 ]))
 return ['### '+w.code+' · '+w.title,'**'+a.title+'** '+a.intro,
  '第 1 轮校准，在 '+code(w.point)+' 对照公开接口。原工程'+(w.task==='receipt'?'返回 ':'')+a.before+'。独立修复后，'+a.after+'。'+a.effect,
  '[原始工单](../../workshop/tasks/'+w.task+'/TASK.md)　[输入及响应摘录](../../'+root+'/examples.json)　'+code('bash workshop/local.sh inspect example '+w.task),
  '项目有 '+num(w.size.lines)+' 行 Go。每轮安排 '+num(w.meta[0].checks)+' 个检查点和 '+w.meta[0].restarts+' 次从存档重开。'+z.main+' '+z.near,
  outcome,
  '**扩量判定**　'+z.gate+' '+(w.gate.expand?'保留原 12 份，追加 45 份。下表仅使用首轮四档，避免改变选题依据。':'因此该题保留原来的 12 份。'),
  v,
  '稳定检出列的分母是正常对照有效的套数。未交卷项不计入移植，缺少执行记录的情况可在开发明细中查到。'
 ].join('\n\n')
}
function sample(d){
 const e=illustration(d)
 const {x,y,pass,skip,w,v}=e
 const [file,line]=pass.line.split(':')
 const rows=[[x,pass],[y,skip]].map(([r,c])=>['['+r.id+'](../../'+root+'/submissions/'+r.id+')',r.ready?'通过':'未通过',c.hits.join(' / '),c.results.join(' / '),probeLabels[c.state]])
 return ['## '+exampleText.title,exampleText.intro,
  w.title+'的「'+v.name+'」在两份独立开发中的结果如下。先固定同一份正确实现，再单独引入这个回退。两个正常对照均三次通过。',
  table(['提交','完整交付','触发次数','执行结果','判定'],rows),
  '第一份的 '+code(pass.test)+' 连续三次指向 ['+pass.line+']('+sourceLink(x.id,file,line)+')。'+(skip.state==='missed'?'第二套测试三次都走到了该行为，仍然通过。':'第二套测试三次都没有走到发生改变的行为。')+' 触发次数覆盖整套测试，需要结合代码理解断言与行为的关系。',
  exampleText.low+' [单张一页的检查]('+sourceLink(y.id,'shift_test.go',61)+')　[先保存读数]('+sourceLink(y.id,'shift_test.go',134)+')　[再比较读数]('+sourceLink(y.id,'shift_test.go',149)+')',
  exampleText.high+' [明确的期望值]('+sourceLink(x.id,'handoff_test.go',117)+')',exampleText.note,
  '```bash\n'+[x,y].map(r=>'bash workshop/local.sh inspect '+r.id+' '+v.key+' 1').join('\n')+'\n```'
 ].join('\n\n')
}
export function markdown(d,s=narrative(d)){
 const p=d.pilot,t=d.totals
 const pairs=table(['工单','系列','完整交付 / 3','用时中位秒','High 用时倍数','检出中位 / 8','相邻中位','输出倍数'],s.pairs.map(x=>{
  const a=x.low,b=x.high,n=secondary(x.task).length
  return [x.order,x.name,fmt(a.ready,b.ready),fmt(dec(a.med.seconds),dec(b.med.seconds)),rate(x.duration),fmt(a.med.caught??'—',b.med.caught??'—'),fmt(ratio(a.med.adjacent,n),ratio(b.med.adjacent,n)),rate(x.output)]
 }))
 const versions=d.pairs.filter(x=>x.type==='version')
 const extra=versions.length?['## 中断恢复 · 追加的 15 档',
  '**原始判定**　'+s.expanded.more+' '+s.expanded.focus+' 原工具占用了部分子进程的交接输入。同一批代码的统一复核见下方，原结果不作追溯替换。',
  table(['触发扩量的回退','稳定检出','未触发','触发未检出','待复核'],s.expanded.cases.map(c=>[c.name,c.detected,c.untouched,c.missed,c.review])),
  '### 同一工单、相同档位换版 · 原判',s.expanded.result,
  '同工单、同档位，GPT-6.3 Astra 减去 GPT-6.2 Astra。倍数是新版除以旧版。Low 和 High 会跨越试跑与追加时段，其他档位在追加批次内比较。每档仍只有三份，不能视为独立复现实验。',
  table(['工单','档位','完整交付差','检出中位差','相邻中位差','用时倍数','输出倍数'],versions.map(x=>[
   title(x.task),x.right.split(' ').at(-1),sign(x.ready),sign(x.complete?x.caught:null),sign(x.complete?x.adjacent:null),rate(x.duration),rate(x.output)
  ])),
  '### 子进程复核 · 全部 57 份原提交',
  d.recovery.issue+' '+d.recovery.fix,
  d.recovery.result+' '+d.recovery.more+' '+d.recovery.matched,
  d.recovery.orderNote+' [提交源码]('+sourceLink(d.recovery.order[0].id,'shift_test.go',213)+')　[两次验收的子测试顺序](../../'+root+'/examples.json)',
  d.recovery.example.detail+' 查看[发送材料]('+sourceLink(d.recovery.example.id,d.recovery.example.path,181)+')、[读取材料]('+sourceLink(d.recovery.example.id,d.recovery.example.path,122)+')和[核对展板]('+sourceLink(d.recovery.example.id,d.recovery.example.path,141)+')。',
  code('bash workshop/local.sh inspect relay-astra62-xhigh-restore-1 retain 1')+' 可查首轮的输出。计数记录 2 个子进程、4 次主进程触发与 1 次子进程触发。',
  '单独保留[旧文件的断言分歧](../../'+root+'/submissions/carbon-medium-restore-3/files/shift_handover_test.go.txt#L676-L686)。'+d.recovery.items.find(x=>x.cause==='legacy').explanation+' 该项不计入子进程问题。',
  table(['档位','原有效','复核有效','八项全检出','检出中位 / 8','相邻中位 / 3','取消保展','保留旧作'],d.recovery.tiers.map(g=>[g.label,g.before+'/3',g.valid+'/3',ratio(g.all,g.valid),g.mid,g.adjacent,ratio(g.abandon,g.valid),ratio(g.retain,g.valid)])),
  '复核中位数要求三套正常对照均有效。下面单列同一批提交在修正后工具上的结果，不增加开发样本。',
  table(['同档换版','6.2 检出中位','6.3 检出中位','检出差','6.2 相邻中位','6.3 相邻中位','原开发用时倍数'],d.recovery.versions.map(v=>[efforts[v.a.split('-').at(-1)],v.old,v.current,sign(v.diff),v.oldNear,v.newNear,rate(v.seconds)])),
  '子进程复核使用 '+num(d.recovery.boxes)+' 个容器，完整交付结果发生变化的有 '+d.recovery.changes+' 份。详情见 [复核方案](../../workshop/relay/README.md) 和 [原判与复核逐份对照](recovery.csv)。'
 ].join('\n\n'):''
 const attempts=table(['提交及源码','投诉现场','主交付','竞态版','完整交付','检出','相邻','开发秒','首个未通过环节'],d.rows.map(r=>[
  '['+r.id+'](../../'+root+'/submissions/'+r.id+')',r.unresolved?'缺证':r.complaint?'通过':'未过',r.primary?'通过':'未过',r.race,r.ready?'通过':'未过',ratio(r.caught,8),ratio(r.adjacent,secondary(r.task).length),dec(r.seconds),r.reason??'—']))
 return [
 '# 修完眼前的 Bug，测试还守得住吗？',
 '后端模型评测 '+tag+'　·　'+mdDate(d.finished)+'　·　'+downloads,
 '## 先看四档试跑',
 '> 原判严格按开发前冻结的规则计算。两套补充复核分别处理参考副本对换行的解析、子进程输入被测试工具占用的问题。两套复核都使用原提交，不影响扩量决定。',
 '**'+s.verdict+'。** '+s.first+' '+s.quality,
 '同一份 Go 项目拆出三张独立工单。GPT-6.3 Astra、Gemini 4 Neon 各选 Low 和 High，每题每档三次全新开发。业务和现场材料是本地合成的。开发调用、工具计时、编译、重开进程和验收全部实际执行。',
 pilotTable(d),
 '试跑 '+p.submitted+'/36 合规提交，'+p.self+' 份通过历史与新增测试，'+p.ordinary+' 份三轮普通验收全部通过，'+p.racePass+' 份竞态版通过，'+p.alarm+' 份出现数据竞争报告。静态检查通过 '+p.vet+' 份，未通过 '+p.badVet+' 份。普通轮次中另有 '+p.blocked+' 个响应因前一步无法恢复而受阻，不能当作独立根因。',
 '## High 多花的时间换来了什么？',
 '按 Low → High 阅读。'+s.second+' '+s.third,
 pairs,
 '所有成本列均取单档三次开发的中位数，包含自测和等待。测试列以正常对照有效的套数计算，只有双方都具备三套有效对照时才比较检出差。相邻回退是八种回退中原工程未出现的那一部分，分母分别为 3、3、5。输出量由客户端报告，只作同工具对照。',
 '### 三张工单合在一起看',
 '每档恰好九次独立开发。'+s.direct+' 以下合计按有效对照逐项累加，相邻回退各题分别贡献最多 9、9、15 项。单题比较和三题合计的分母不同。',
 table(['档位','完整交付','全八项均检出','原有回退','相邻回退','合计开发秒','输入量合计','输出量合计'],d.balanced.map(g=>[
  g.label,g.ready+'/9',ratio(g.all,g.valid),ratio(g.checks-g.near,g.possible-g.adjacentMax),ratio(g.near,g.adjacentMax),dec(g.usage.seconds),num(g.usage.input),num(g.usage.output)
 ])),
 '合计开发秒是每次用时相加，包含并行重叠时间。输入量和输出量来自各自客户端的 token 统计，不能直接换算为费用。全部实际开发的工具记录如下。',
 table(['工具','版本','调用次数','回传型号次数','输入量合计','输出量合计'],Object.entries(d.usage).map(([tool,u])=>[tool,d.cli[tool].version,u.n,u.identified,num(u.input),num(u.output)])),
 '## 哪几张工单继续扩大？',
 s.expansion+' [预先冻结的规则](../../workshop/protocol.md)要求先核对原始响应，再按题封存[决定](../../'+root+'/decision.json)。有工具记录不完整或全部未交付的题目不进入扩量。',
 '- **交付差**要求相差至少两份，较低档至少两次独立开发在同一业务点连续三轮出错。排除受阻的后续步骤。\\n- **测试差**要求 12 份全部交付、12 套正常对照都有效，同一对档位至少两种相邻回退同方向呈现 3/3 对 0/3。零检出只接受三次未触发或触发后仍通过。'.replace('\\n','\n'),
 '各题的第一张表按档位列三份开发的结果，行数为中位数。实现改动按增加与删除之和计算，新增测试另列。第二张表专门展示首轮四档的回退检出。扩量由已有结果选择，存在选题和时段偏差。',
 ...d.work.map((w,i)=>workOrder(w,s.detail[i])),extra,sample(d),
 '## 补充复核 · '+d.review.summary.title,
 d.review.summary.problem+' '+d.review.summary.repair,d.review.answer+' '+d.review.summary.limits,
 '**四种异常输入都能拒绝的份数**　'+d.review.byTier+' 此处检查提交的实现，和它写的测试能否检出八项回退是两个指标。',
 d.review.impact+' 运行 '+code('bash workshop/local.sh inspect follow-neon-low-migrate-1 samples')+' 可看失败响应摘录。',
 '可直接对照 [Neon Low 第 1 份]('+sourceLink('neon-low-migrate-1','internal/feed/cursor.go',295)+') 与 [Neon High 第 3 份]('+sourceLink('neon-high-migrate-3','internal/feed/cursor.go',272)+')。两份都使用严格解码，后一份在解码前另行检查回车和换行。补充输入只差这一个字符。',
 table(['提交','原检出','修正后检出','正常与合法空白','拒收编码层换行','重复偏差'],d.review.rows.map(r=>[
  code(r.original),r.beforeValid?ratio(r.before,8):'对照无效',ratio(r.after,8),r.validInputs?'三轮通过':'未全过',r.allEdge?'三轮通过':'未全过',r.repeated.join('、')||'—'
 ])),
 '复核共运行 '+num(d.review.boxes)+' 个容器。两代记录分别测试 CR、LF。每份提交单独复验原有行为，八种回退的检出仍只依赖原八项。'+
  '[复核方法与命令](../../workshop/recheck/README.md)　[逐份对照与移植明细](supplement.csv)　[测试源码]('+sourceLink(d.review.origin,d.review.plan.path,577)+')',
 '## 两项复核后，升档的比较有变化吗？',
 s.pairedReview.detail+' '+s.pairedReview.note+' 原判中 Neon 的配对只含两题。以下只统计原来四档的 36 份提交，不使用追加的 45 份。',
 table(['系列','工单','Low 相邻检出','High 相邻检出'],s.pairedReview.pairs.map(p=>[p.name,p.code,ratio(p.low,p.possible),ratio(p.high,p.possible)])),
 '## 可复核数据',
 csvLinks,
 '### 每次独立开发',
 attempts,
 '## 验收与解释边界',
 '- **投诉现场**只算现场所在业务组三轮全通过。**主交付**要求合规提交、构建成功、七个原有测试和至少一个新增测试通过，三轮独立外部验收全部通过。**完整交付**另要求竞态版通过且未报告数据竞争。go vet 单列。',
 '- 每轮有 823 个上一版的回归点。保存后仅把存档交给新进程重新载入，检查完整展板及暂存进度。没有模拟突然掉电时的磁盘行为。并发检查限于实际执行的调度。',
 '- 从独立修复与模型提交中分离新增测试。移植到独立正确实现和八个单项回退，各跑三次。正常对照三次通过且有共同通过测试才可评分。稳定检出要求三次均触发，且同一测试的同一位置连续失败。出现超时、程序异常或证据不一致时保留待复核标记。',
 '- 每份开发上限 45 分钟，每个客户端最多三个并行工作区。Codex 只记录请求型号，Gemini 记录客户端回传。没有保留完整生成对话。能直接评估现场修复结果，不能从编辑行数推断思考过程。',
 '- 每档每题仅三份提交，反复验收不增加开发样本。三道题共享工程背景。测试检出衡量预设的变更，无法推导真实事故概率或其他项目表现。试跑与扩量不汇总成总分。',
 '### 原始证据和离线复算',
 '第二套读取程序直接检查普通验收的 '+num(d.audit.ordinary)+' 个观测位置，其中 '+num(d.audit.blocked)+' 个因上一步失败而受阻。按原始响应核对，新进程恢复成功 '+d.audit.resumed+'/'+d.audit.restarts+' 次。另核对 '+d.audit.checks.caught+' 组稳定检出对应的三轮测试名与代码行，校准的 24 组单列。',
 '校准覆盖 '+d.controls+' 个配置。手写测试在正常副本上通过，稳定检出 24/24 种回退。合计 '+num(t.containers)+' 次容器执行和 '+num(t.builds)+' 份构建记录。完整 ZIP 共收录 '+num(t.files)+' 份原始记录，按 [SHA-256 清单](../../'+root+'/evidence.sha256) 校验。',
 '```bash\nbash workshop/local.sh check\nbash workshop/local.sh full\nbash workshop/local.sh inspect example restore\nbash workshop/local.sh inspect '+d.rows[0].id+' files\n```',
 '源码仓库用 check，完整 ZIP 用 full。两者都不会发起模型请求或启动容器。[运行说明](../../workshop/README.md)　[冻结输入](../../'+root+'/inputs.json)　[归档索引](../../'+root+'/index.json)　[前版报告](../lab-150/README.md)',
 '冻结输入 SHA-256　'+code(d.config)
 ].filter(Boolean).join('\n\n')+'\n'
}
