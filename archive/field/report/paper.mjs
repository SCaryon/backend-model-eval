import {loadData} from '../judge/run.mjs'
import {evidenceDir} from '../plan.mjs'
import {loads} from '../judge/relay.mjs'
import {findings,performanceStats,controls,n,perc,signed,narrow,pOf,worksExample,familyFootprint,sharedScope,effortUsage,diagnosticTime} from './notes.mjs'
import {nameOf,label,efforts,download} from './data.mjs'
import {detailCells,examplesOfMiss,testCaution} from './diagnostic.mjs'

const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const pad=i=>String(i).padStart(2,'0')
const group=(p,i,a)=>!!(i&&p.name!==a[i-1].name)
const table=(title,rows,cls='',lines=[])=>`<div class="${cls}"><table><thead><tr>${title.map(x=>'<th>'+x+'</th>').join('')}</tr></thead><tbody>${rows.map((r,i)=>`<tr class="${lines[i]?'fam':''}">${r.map(x=>'<td>'+x+'</td>').join('')}</tr>`).join('')}</tbody></table></div>`
const tiles=a=>'<div class="tiles">'+a.map(([title,v,unit])=>`<div><label>${title}</label><b>${v}<small> ${unit??''}</small></b></div>`).join('')+'</div>'
const head=(s,t,p)=>`<div class="section">${s}</div><h1>${t}</h1><p class="sub">${p}</p>`
const muted=s=>`<p class="muted">${s}</p>`
const box=(title,content,warn=false)=>`<aside class="box${warn?' warn':''}"><h3>${title}</h3><p>${content}</p></aside>`
const heat=(v,max=3,show=false)=>`<span class="heat q${v===max?3:v===0?0:v>=max/2?2:1}">${v}${show?'/'+max:''}</span>`
const code=v=>`<span class="mono">${esc(v)}</span>`
function footerPage(d,title,content,ix,count){
 const m=d.meta
 return `<section class="page"><div class="running"><b>后端交付实测　/　${title}</b><span>${m.phase==='pilot'?'四档试跑 · ':''}v${m.version}　 · 　${m.day}</span></div><div class="pc">${content}</div><div class="folio"><span>原生 CLI　 /　${d.matrix.length} 个档位　 /　${d.total.n} 次独立开发　 /　每题 3 次</span><b>${pad(ix+1)}　/　${pad(count)}</b></div></section>`
}
function chart(d){
 const plan=loads()[2]
 const candidates=[{dir:'runs/field-controls/relay-reference',name:'参考实现',color:'#3c5eb4'},{dir:'runs/field-controls/relay-slow',name:'串行修正版',color:'#b86727'}]
 const p=pOf(d,d.leaders[1])
 if(p)candidates.push({dir:evidenceDir(p.id+'-relay-1'),name:nameOf(p)+' · 第 1 次',color:'#057b58'})
 const x=ms=>42+ms/4400*585,y=f=>18+(1-f)*147
 const ids=new Set(plan.Input.filter(o=>!plan.Down[o.Job.Merchant]).map(o=>JSON.stringify([o.Job.Merchant,o.Job.ID])))
 let lines=''
 for(const c of candidates){
  const t=JSON.parse(loadData(c.dir,'relay').rounds[0].stdout).Traces[2]
  const seen=new Set()
  let path='M'+x(0)+' '+y(0)
  for(const e of [...t.Calls].sort((a,b)=>a.End-b.End)){
   const id=JSON.stringify([e.Job.Merchant,e.Job.ID])
   if(!ids.has(id)||seen.has(id)||e.Cancelled||![200,204].includes(e.Status)||e.End>4400000)continue
   seen.add(id)
   path+='H'+n(x(e.End/1000),2)+'V'+n(y(seen.size/ids.size),2)
  }
  lines+=`<path d="${path}H${x(4400)}" stroke="${c.color}" stroke-width="2.2" fill="none" ${c===candidates[0]?'stroke-dasharray="4 3"':''}/>`
 }
 const grid=[0,.25,.5,.75,1].map(v=>`<path d="M42 ${y(v)}H627" stroke="#dbe6df"/><text x="34" y="${y(v)+4}" text-anchor="end">${v*100}%</text>`).join('')
 const ticks=[0,800,1600,2400,3200,4000].map(ms=>`<text x="${x(ms)}" y="184" text-anchor="middle">${ms}</text>`).join('')
 return `<div class="plot"><div class="lines">${candidates.map(c=>`<span><i style="background:${c.color}"></i>${c.name}</span>`).join('')}</div><svg viewBox="0 0 650 191" xmlns="http://www.w3.org/2000/svg" style="font-size:10.5px;fill:#526a67">${grid}${ticks}<path d="M${x(800)} 8V165M42 ${y(.95)}H627" stroke="#a26d15" stroke-dasharray="3 3"/>${lines}<text x="642" y="184" text-anchor="end">ms</text></svg></div>`
}
export function paper(d){
 const {total:t,matrix:ps,rows,per,meta:m}=d
 const f=findings(d),a=performanceStats(d),co=controls()
 const sections=[]
 const pub=(name,body)=>sections.push([name,body])
 const h=ps.map(group)
 const range=v=>n(v.min,0)+'–'+n(v.max,0)
 const both=ps.filter(p=>p.all.accepted===6).length
 pub('结论',`<div class="fig"><div class="section">工程交付研究　/　原生工具　·　两道 Go 工单</div><h1>存量需求迭代与局部故障恢复</h1>
 <div class="big"><b>${t.complete}</b><span>/ ${t.n}</span><strong>次独立开发全部达标</strong></div>
 <p>${f.message}</p></div>`+
 tiles([['交付基线通过',t.accepted,'/ '+t.n],['作品全部达标',per.works.complete,'/ '+per.works.n],['通知全部达标',per.relay.complete,'/ '+per.relay.n],['连续三次达标题组',d.stableTasks,'/ '+t.n/3]])+
 '<h2>不同工作目标下的选择</h2>'+
 table(['目标','本轮工具组合','实际观测'],f.advice.map(([goal,p,v])=>[goal,p?nameOf(p):'—',v]))+
 muted('先筛选两题 6/6 或对应任务 3/3，再比较用时或健康消息 P95。开发秒数包含工具等待、实现和自测。')+
 '<h2>这次测了什么</h2><p>作品题在已有 Go 项目中增加筛选与分面统计，检查历史兼容、分页和实时撤回。通知题处理商户积压，在正常、单商户故障和双商户故障叠加限流三种情况下核对实际送达。</p>'+
 box('选档时看什么',f.effort+' '+f.weak)+
 (testCaution(d)?box('交付快，维护时也要看测试',testCaution(d),true):'')+
 muted('每档每题只做 3 次独立开发。5 轮负载复测使用同一份代码。这里比较本次原生 CLI 交付表现，不能推断纯模型能力、有效工时或实际费用。'))
 pub('全档对照',head('01　/　按任务比较','同样的交付要求，各档用了多久','共有 '+both+' 个档位的 6 次交付都通过基线，其中 '+d.stable.length+' 个也达到了全部性能要求。用时按每题 3 次、两题合计 6 次分别取中位数。')+
 table(['模型与档位','作品达标','作品秒','通知达标','通知秒','两题达标','中位秒','范围 / 秒'],ps.map(p=>[nameOf(p),heat(p.works.complete,3,true),n(p.works.time.median),heat(p.relay.complete,3,true),n(p.relay.time.median),heat(p.all.complete,6,true),n(p.all.time.median),range(p.all.time)]),'tight',h)+
 muted('绿色表示该列全部通过。末两列为 6 次开发的中位数与最短至最长用时。工具等待包含在内。'+(rows.some(r=>r.signals.length)?'GPT-6.3 Astra Medium 通知第 2 次出现一次传输异常，原会话继续完成，保留全部耗时。':''))+
 box('单次表现与稳定性','每次开发都只有一次交付机会。本轮单次达标比例为 '+perc(t.complete,t.n)+'，按同档同题分组，3/3 全过比例为 '+perc(d.stableTasks,t.n/3)+'。两者回答的问题不同。'))
 const groups=d.work.groups
 const matches=groups.reduce((a,g)=>a+g.matches,0)
 const missCell=k=>k?'<span class="weak">'+k+'</span>':'0'
 pub('作品筛选',head('02　/　存量多文件项目','加上筛选后，旧接口和翻页还对吗','检查 '+per.works.n+' 份作品服务，每份 11 组、217 个请求。实测共 '+matches+' / '+m.queries+' 个响应符合预期。最后四列展示模型作答前的对照实验，每列取一份实现，数字为不符合的请求数。')+
 table(['检查项目','每份请求','实测符合','未改旧版','漏撤回','缓存少条件','快照用新类型'],groups.map(g=>[g.name,g.checks,g.matches+' / '+g.observed,...['legacy','revoked','cache','stale'].map(k=>missCell(g.failures[k]))]),'',groups.map(g=>g.name==='缓存切换'))+
 muted('前八组检查功能，后三组检查可靠性。同号指不同创作者使用相同作品 ID。跨窗口测试要求在多个索引窗口中找到稀疏结果。独立参考实现通过全部 217 个请求。')+
 '<h2>一次翻页，同时检验快照和即时撤回</h2><p>'+worksExample(d)+'</p>'+
 box('为什么对照会失败','快照要保留首次翻页时的内容和分类，撤回却要立即生效。缓存也必须区分筛选条件。例如 W016 只请求视频，忽略条件的缓存对照直接返回了上一个请求的照片。')+
 muted('每条续页请求使用对应实现发出的游标。并发组在同一服务上交错读取，通过这些请求无法证明完全没有数据竞争。'))
 pub('商户通知',head('03　/　从投递到恢复','功能、可靠性与性能分开看','通知题收到 '+per.relay.submitted+' 份合规提交，'+per.relay.accepted+' 份通过交付基线。其中 '+per.relay.complete+' 份在五轮中至少四轮达到性能目标。')+
 table(['模型与档位','L1','L2','L3','达标轮','可比','健康 P95','恢复','放大','MiB'],ps.map(p=>{
  const v=p.relay
  return [nameOf(p),heat(v.L1),heat(v.L2),heat(v.L3),v.wins+'/15',v.perfCount+'/3',n(v.dualP95),n(v.dualRecovery),n(v.dualRetries,3),n(v.peakKB? v.peakKB/1024:null)]
 }),'tight',h)+muted('L1、L2、L3 按三次开发分别统计，彼此不抵消。达标轮为三份实现的五轮之和，每轮都要覆盖三种负载。末列为执行三种负载的进程内存高水位中位数，单位为 MiB。')+
 box('如何比较延迟','可比列是通过完整交付基线的实现数。健康 P95 和恢复时间为双商户场景的毫秒数，放大指尝试次数除以唯一消息数。每份先取五轮中位数，再在合格实现间取中位数。没有合格记录标记为横线。')+
 muted('健康商户包含偶发限流商户。P95 从场景开始算起。恢复时间按每家故障结束到该商户最后一次成功送达分别计算，再取最大值。'))
 pub('性能诊断',head('04　/　五轮负载与校准','局部故障期间，健康消息等了多久','以下曲线展示双商户故障时，健康消息在各时点已成功送达的比例。虚线标记 800 毫秒和 95% 的目标。')+
 chart(d)+muted('均取第 1 轮。'+(f.relay?'候选取通知 3/3 达标且开发中位时间最短档位的第 1 次开发。':'图中仅展示两份对照。')+' 单轮曲线仅用于解释时序，最终判定使用完整的五轮。')+
 '<h2>基线对照与实测</h2>'+
 table(['对照实现','正常 P95','单商户 P95','双商户 P95','达标轮'],co.map(c=>[c.name,n(c.normal.median),n(c.hot.median),n(c.dual.median),c.wins+'/5']))+
 muted('两份对照的功能和可靠性均达标。取五轮健康消息 P95 中位数，单位毫秒。')+
 '<h2>三种负载的达标轮次与超标次数</h2>'+
 table(['负载','达标轮次','健康送达','重试放大','恢复时间','未送完'],a.results.map(c=>[c.name,c.wins+'/'+c.total,c.failures.healthy,c.failures.amplification,c.failures.recovery,c.failures.complete]))+
 muted('后四列按复测轮次统计该项未过次数，可以重叠。正常突发没有持续故障商户。')+
 (d.independent?box('重新核对每次投递','共 '+d.independent.calls+' 次调用，其中 '+d.independent.limited+' 次返回 429、'+d.independent.unavailable+' 次返回 503。每个场景内去重，跨轮合计 '+d.independent.jobs+' 条消息，均只成功一次。健康消息按期送达 '+d.independent.timely+'/'+d.independent.healthy+' 条。最慢一组健康 P95 为 '+n(d.independent.peaks.p95MS)+' 毫秒，最慢商户恢复耗时 '+n(d.independent.peaks.recoveryMS)+' 毫秒。'):
 box('重复测量的意义','每轮单独起容器，固定同一份代码和资源限制。每个场景还要满足每条消息仅成功一次，达标判定使用未舍入值。')))
 const contrast=f.changes
 const pct=x=>Number.isFinite(x)?signed(Number(n(x)))+'%':'—'
 pub('档位与代价',head('05　/　同一工具内相邻档位','升档后，开发时间和用量怎么变',f.effort)+
 table(['模型','档位变化','达标次数','原档秒','升档秒','用时变化','输出变化'],contrast.map(p=>[p.family,efforts[p.from]+' → '+efforts[p.to],p.before+' → '+p.after,n(p.fromTime),n(p.toTime),pct(p.ratio),pct(p.outputChange)]),'tight',contrast.map((p,i)=>i&&contrast[i-1].family!==p.family))+
 muted('每档使用两题合计 6 次观测。升档前后的用时和输出用量均取中位数，变化以原档为参照。'+effortUsage(d))+
 '<h2>共同档位对照</h2>'+
 table(['系列','样本','交付通过','全部达标','三次均达标题组','开发中位秒'],d.byFamily.map(b=>[b.name,b.main.n,b.main.accepted,b.main.complete,b.stable+'/'+b.main.n/3,n(b.main.time.median)]),'tight')+
 muted((m.phase==='all'?'各系列都取 Low、Medium、High，每个系列 18 次独立开发。':'试跑仅取 Low 和 High。')+' 更高档只在系列内部对照。不把不同 CLI 的 token 字段直接换算为实际费用。'))
 const causes=d.issues.slice(0,6)
 const studies=examplesOfMiss(d)
 const witnesses=[]
 for(const task of ['works','relay']){
  const eligible=rows.filter(x=>x.task===task&&x.proof&&!x.complete)
  const ex=eligible.find(r=>r.L0===false)??eligible.find(r=>r.L1===false||r.L2===false)??eligible[0]
  if(ex)witnesses.push(ex)
 }
 const explain=r=>{
  const p=r.proof
  if(r.task==='works'){
   return esc(p.id+' · '+p.group+'。'+p.note+'。预期 HTTP '+p.expected.code+'，实际 '+p.actual.code+'。'+
    (p.expected.body?.count!=null?'预期 '+p.expected.body.count+' 条，实际 '+(p.actual.body?.count??'未知')+' 条。':'')+
    (p.use?'使用前页 '+p.use+' 的游标。':''))
  }
  return esc((p.run?'第 '+p.run+' 轮':'功能组')+' · '+p.group+'。'+p.note+'。'+
   (p.p95!=null?'健康 P95 为 '+n(p.p95)+' 毫秒，投递放大 '+n(p.amplification,3)+' 倍。':
   '唯一消息 '+p.unique+' 条，成功 '+p.success+' 次、拒绝 '+p.rejected+' 次。'+(p.call?'定位至第 '+(p.index+1)+' 次调用。':'')))
 }
 pub('交付质量',head('06　/　交付与人工复核','交付后的代码审查要看多少内容',f.weak+' 以下按独立开发去重，静态检查与行为结果分开报告。')+
 tiles([['业务底线违约',t.L0Fail,'份'],['底线观测不足',t.L0Unknown,'份'],['通过提交测试',t.self,'份'],['通过静态检查',t.vet,'份']])+
 (causes.length?table(['工单','未达标信号','份数','示例档位 / 次序'],causes.map(c=>{
  const r=rows.find(v=>v.id===c.ids[0])
  return [label[c.task],esc(c.reason),c.ids.length,narrow(r)+' · '+r.n]
 })):box('校准对照仍能检出错误','刻意去掉撤回检查和消息去重时，独立账本能分别识别不可见作品出现在结果中、同一条消息实际送达多次。'))+
 (witnesses.length?'<h2>从原始观测定位</h2>'+witnesses.map(r=>box(label[r.task]+'　/　'+nameOf(r)+' · 第 '+r.n+' 次',explain(r),true)).join(''):'')+
 '<h2>变更范围</h2>'+
 table(['工单','合规提交','实现文件中位数','实现变动行中位数','测试新增行中位数'],['works','relay'].map(t=>[label[t],per[t].submitted,n(per[t].files),n(per[t].lines.median),n(per[t].tests)]))+
 muted('实现变动行包括新增行和删除行，不含测试。新增测试单独计行。复制的文件或自动格式化也会增加变动行数。')+
 '<h2>共同档位的代码规模</h2>'+
 table(['模型','作品份数','通知份数','作品变动行','作品测试行','通知变动行','通知测试行'],familyFootprint(d),'tight')+
 muted(sharedScope(d)+'各列取中位数，高于 High 的档位不在本表中。')+
 (studies.length?'<div class="twoup">'+studies.map(s=>box(s.title,s.explanation,true)).join('')+'</div>':'')+
 muted('可在离线报告的“测试复核”中打开两份源码，直接查看断言。没有采集人工评审通过率或返工工时。'))
 if(d.diagnostic){
  const z=d.diagnostic
  pub('新增测试',head('07　/　探索性复核 · 不计分','新增测试能发现哪些回归','作品题 '+z.perTask.works.four+'/'+z.perTask.works.n+' 份、通知题 '+z.perTask.relay.four+'/'+z.perTask.relay.n+' 份测试稳定检出各自题目的四种回归。'+diagnosticTime(d))+
   table(['回归行为','稳定检出','触发未检出','未触发','无偏差','待查或未知'],z.groups.map(g=>[g.name,g.caught,g.missed,g.untouched,g.unchanged,g.unknown]),'tight review-grid',[false,false,false,false,true])+
   '<h2>每档 3 份提交中稳定检出的份数</h2>'+
   table(['模型与档位','类型报错','多类型','统计','翻页','同号','拒绝','退避','取消'],ps.map(p=>[nameOf(p),...[...detailCells(rows,p.id,'works'),...detailCells(rows,p.id,'relay')].map(v=>v===3?v:'<span class="shortfall">'+v+'</span>')]),'tight review-grid split',h)+
   muted('前四列为作品，后四列为通知。首次自测与三次正常对照均通过，在副本上三次实际触发且命中共同失败测试和断言行才计为检出。未触发可能因为测试绕过公共接口。忽略等待要求后实际退避仍够长的情况列为无偏差。'))
 }
 pub('协议与复核',head((d.diagnostic?'08':'07')+'　/　证据边界','如何复算本轮结果','先验证对照，再冻结工单和验收程序。试跑与扩展共用同一份输入。旧版的单题成绩保留原口径，未与这轮比较。')+
 '<div class="prose"><h2>样本如何组成</h2><p>选用 GPT-6.3 Astra 和 Gemini 4 Neon 的 Low、High 共 4 档试跑。每档独立完成两道题各三次。试跑中作品 '+m.gate.works.full+'/12、通知 '+m.gate.relay.full+'/12 达标。'+(m.phase==='all'?'随后新增 15 档的 90 次开发。试跑直接纳入 114 次，不另计入分母。':'当前只列出这 24 个样本。')+'</p>'+
 '<p>工具为 '+esc(m.cli.codex.version)+' 和 agy '+esc(m.cli.agy.version)+'。每次从新目录开始，同一任务仅给一次机会。'+rows.filter(r=>r.observed.length).length+' 个会话回传过型号，其余记录请求型号。工具和账号环境均属于本次实验条件。</p>'+
 '<h2>在什么条件下验收</h2><p>每次开发不超过 45 分钟。编译限时 130 秒，Go 测试限时 120 秒，外层限时 140 秒。验收容器使用 1 CPU、128 MiB 内存、无外部网络和只读根目录。开发完成后再串行验收，逐次核实镜像与清理记录。</p>'+
 '<p>外部程序独立推算作品预期响应和投递账本。通知适配器与被测程序同进程，使用真实计时器和本地模拟回调。没有真实支付、生产网络、跨进程数据迁移或并发竞态检测。主机背景负载和服务端模型更新仍可能影响观测。</p>'+
 '<h2>如何判定一次交付</h2>'+
 '<p>要求合规提交、可编译、原测试与新增测试通过。L0 检查直接可见的业务底线违约，L1 检查功能和回归，L2 检查并发和恢复。通知还需达到 L3 性能目标。即使部分层级失败也保留其他层级结果。</p>'+
 '<p>每轮负载均需在 800 毫秒内送达至少 95% 健康消息，尝试放大不超过 1.20 倍，故障商户恢复后 1,000 毫秒内清空并完成全部消息。各项按未舍入值判定。达到 4/5 轮才通过性能目标。</p>'+
 box('离线复核','完整包中运行 '+code('bash field/local.sh check')+'。核对 '+m.containers+' 个正式验收容器、'+m.queries+' 个作品响应、'+m.loads+' 轮负载和 '+m.controls+' 个校准容器。文件包含变更源码、答题材料、验收记录与报告。<br><a href="'+download+'">打开私有仓库发布页与交互报告下载</a>')+
 (d.diagnostic&&m.phase==='all'?'<h2>补充实验的校验说明</h2><p>另有 '+(d.diagnostic.runs+d.diagnostic.controls)+' 次测试执行。原校验脚本对 JSON 省略的空原因字段报错。保留原程序与全部记录，由 '+code('node field/check-diagnostic.mjs')+' 逐次复算，并核对重新生成的汇总与原文件每个字节都一致。该命令也包含在完整复核中。</p>':'')+
 '<h2>SHA-256</h2><p>冻结输入　'+code(m.config)+'</p><p>观测摘要　'+code(m.evidence)+'</p></div>')
 return sections.map(([title,body],i)=>footerPage(d,title,body,i,sections.length)).join('\n')
}
