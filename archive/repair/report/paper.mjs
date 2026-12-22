import {tasks,names} from '../lib.mjs'
import {dec,download,tag} from './data.mjs'
import {headline,action,selection,sample,coverageNote,sourceURI} from './notes.mjs'
import {delta,fold,objects,comparison,contrast,stories,observation} from './insights.mjs'
import {replay} from './replay.mjs'

const e=x=>String(x??'—').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const format=n=>String(n).replace(/\B(?=(\d{3})+(?!\d))/g,',')
const row=xs=>'<tr>'+xs.map(x=>'<td>'+x+'</td>').join('')+'</tr>'
const table=(head,rows,cls='')=>`<table class="${cls}"><thead><tr>${head.map(x=>'<th>'+x+'</th>').join('')}</tr></thead><tbody>${rows.map(row).join('')}</tbody></table>`
const block=(k,s)=>`<div class="p-block"><h3>${e(k)}</h3><p>${s}</p></div>`
const tip=s=>`<div class="p-call">${s}</div>`
const subtitle=(s,n='')=>`<div class="p-sub"><h3>${s}</h3><span>${n}</span></div>`
const heading=(title,summary)=>`<h2>${title}</h2><p class="p-lead">${summary}</p>`
const strip=xs=>`<div class="p-strip">${xs.map(([n,k])=>`<div><b>${n}</b><span>${k}</span></div>`).join('')}</div>`
const chips=(n,count=3)=>`<span class="p-dot">${Array.from({length:count},(_,k)=>'<i class="'+(k<n?'ok':'bad')+'"></i>').join('')}</span>`
const byTask=d=>tasks.map(k=>d.byTask[k])
function first(d){
 const parts=byTask(d),s=d.total
 return `<div class="p-cover">
 <div class="p-over">GO 1.24.3　　 /　　 两道存量工程工单　　 /　　 ${d.date}</div>
 <h1>存量项目排障</h1>
 <strong>${headline(d)}</strong>
 <p>模型从客服工单出发修复两个 Go 项目。${d.decision&&!d.decision.allowed.length?'原计划最多测 19 档，试跑的四档都修好了故障。两题按约定停止，未追加其余 15 档的 90 次开发。':'提交后分别复核业务结果、竞态版运行和新增测试的回归检出。'}</p>
 ${strip([[d.tiers,'参评档位'],[s.n,'独立开发'],[sample(s.primary,s.n),'主交付通过'],[sample(s.allFour,s.valid),'四种回归均检出']])}
 </div>
 ${subtitle('两道题各有多少份通过','按独立开发次数统计')}
 ${table(['工单','参评档','主交付','交付和竞态','四项检出','有效对照'],parts.map(p=>[p.name,p.profiles,sample(p.total.primary,p.total.n),sample(p.total.ready,p.total.n),sample(p.total.allFour,p.total.valid),sample(p.total.valid,p.total.n)]))}
 <p class="p-mini">主交付含构建、自测和三轮业务验收。竞态版独立执行。四项检出按有效对照计，分母最后一列给出，不改变交付结果。</p>
 ${subtitle('若要选一个日常开发档','只在本次实测里按条件筛选')}
 ${parts.map(p=>block(p.name,e(selection(p)))).join('')}
 <p class="p-text">${e(comparison(d)[0])}</p>
 <div class="p-bottom">${tip('每档每题独立开发三次。试跑决定后续哪些题继续测，未参评的组合没有成绩。用时包含工具等待、开发和自测。样本不足以推算长期表现。')}</div>`
}
function timing(d){
 const parts=byTask(d),notes=comparison(d)
 const {low,high}=d.anchorsOnly
 const cells=d.direct.map(r=>[names[r.task],r.name,dec(r.from),dec(r.to),fold(r.time),fold(r.output),delta(r.primary),delta(r.quality)])
 return `${heading('升到 High 后，多花的时间换来了什么？','只看两题共同的四个试跑档。每道题的两个系列都从同一个初始版本开始，Low 和 High 各开发三次。')}
 ${strip([[sample(low.primary,low.n),'Low 主交付'],[sample(high.primary,high.n),'High 主交付'],[sample(low.allFour,low.valid),'Low 四项检出'],[sample(high.allFour,high.valid),'High 四项检出']])}
 ${subtitle('四组同题对照','中位秒数、用量比和通过份数差值')}
 ${table(['工单','模型','Low','High','用时比','输出比','交付 Δ','检出 Δ'],cells,'p-small p-pair')}
 <p class="p-mini">用时比和输出比以 High 除以 Low。Δ 为 High 减去 Low 的通过份数，检出按四项均检出计，仅在两侧的三份对照都有效时比较。工具输出口径不同，不作跨工具换算。</p>
 ${notes.slice(0,-1).map(s=>'<p class="p-text">'+e(s)+'</p>').join('')}
 ${subtitle('试跑后怎样决定预算','原 12 份只算一次')}
 ${parts.map(p=>`<div class="p-gate"><div><b>${p.name}</b>${chips(p.gate.passed,12)}<strong>${p.gate.passed}/12</strong><em>${action(p.run.action)}${p.extended.n?'　+'+p.extended.n+' 份':''}</em></div>
 <p>${e(p.run.reason)}</p></div>`).join('')}
 <div class="p-bottom">${tip('每题若主交付全过、全失败或只有偶发差异，则暂停扩量。工具异常也要先停下复核。须有同一业务检查点在三轮均失败的实例，才能进入人工复核和扩量决定。')}</div>`
}
function ticket(d,key){
 const p=d.byTask[key],h=objects[key],s=p.total
 const list=d.groups.filter(g=>g.task===key)
 const longest=Math.max(...list.map(g=>g.median))
 const cells=list.map(g=>{
  const links=g.ids.map(id=>d.rows.find(r=>r.id===id))
  const dots=links.map(r=>`<a href="${sourceURI(r)}" class="${r.primary?'ok':'bad'}" title="${r.id}"></a>`).join('')
  const seconds=`<div class="p-time"><i style="width:${g.median/longest*100}%"></i><span>${dec(g.median)}</span></div>`
  return [g.label,'<span class="p-dot">'+dots+'</span> '+g.primary+'/3',g.race+'/3',g.ready+'/3',sample(g.allFour,g.valid),seconds,g.lines??'—',g.testLines??'—']
 })
 const c=contrast(d,key)
 const failures=observation(d,key)
 const extra=p.profiles>4?'':`${subtitle('故障现场','第一轮 · 对照与模型实测')}
 ${table(['检查点','初始工程','参考修复','模型符合 / 有观测'],replay(d)[key].map(x=>[x.name,x.before,x.after,sample(x.ok,x.n)]),'p-small p-variants')}
 <p class="p-text">${h.probe}</p>`
 return `${heading(h.title,h.work+h.constraint)}
 ${subtitle('每档的三次开发',p.profiles+' 个档位　/　'+s.n+' 份')}
 ${table(['模型档位','主交付','竞态','两项','四项检出','中位秒','实现行','测试行'],cells,'p-small p-model')}
 <p class="p-mini">圆点从左到右代表三次开发的主交付，绿为通过，橙为未通过。两项指主交付和竞态版同时通过。四项检出的分母为测试对照有效份数。色条按本题最长中位用时缩放。行数取中位数，实现按新增加删除统计。</p>
 ${extra}
 ${block('验收观察',failures)}
 ${block('选择档位',e(selection(p)))}
 <div class="p-bottom">${tip(e(c.line)+' 行数只衡量改动规模，无法直接换算成人工评审时间。')}</div>`
}
function coverage(d){
 const z=d.total
 const variant=p=>`${subtitle(p.name,p.total.valid+' 份有效对照　/　'+p.total.n+' 份开发')}
 ${table(['模拟回退','检出','触发未检出','未触发','待复核','对照不稳','缺失'],p.detail.map(v=>[v.name,'<b>'+v.caught+'</b>',v.missed,v.untouched,v.review,v.control,v.unavailable+v.missing]),'p-small p-variants')}
 <p class="p-text">${coverageNote(p)}主交付与竞态版均通过、但测试未稳定检出四种回归的有效样本有 ${contrast(d,p.task).readyOther} 份。</p>`
 return `${heading('改对一次，测试能守住下一次吗？','保留模型的公开测试，把实现替换为手写的正确版本，再分别换成四份单项行为出错的副本。每个版本独立执行三次。')}
 ${strip([[format(z.transfers),'移植运行'],[sample(z.valid,z.n),'对照有效'],[sample(z.allFour,z.valid),'四种均检出'],[sample(z.overlap,z.n),'三项同时满足']])}
 ${byTask(d).map(variant).join('')}
 <p class="p-mini">三项同时满足指主交付、竞态版和四种回归检出均通过。每行的单位为提交。缺失包括无法移植或未提交。正常对照不稳、超时和崩溃均不能直接判作漏检。</p>
 <div class="p-bottom">${tip('触发未检出表示错误行为三次都执行了，测试却仍然通过。未触发表示三次都没走到变更。待复核还包括只有部分轮次触发、失败断言不一致等情形。')}</div>`
}
function storiesPage(d){
 const examples=stories(d)
 return `${heading('从一次判定回到具体测试','下面按同一种行为回退对照不同提交。只有正确实现连续通过、三次回退都实际触发并留下同一失败测试和行号，才记为稳定检出。')}
 ${tasks.map(k=>{
  const x=examples[k]
  return `${subtitle(names[k]+'　/　'+x.name,'同一档位的两次独立开发')}
  ${x.samples.map(a=>`<div class="p-case"><div><strong>${e(a.name)}</strong><b class="${a.line?'':'weak'}">${a.label}</b></div>
  <p>主交付${a.primary?'通过':'未过'}　·　新增测试 ${a.lines} 行　·　触发 ${a.hits.map(n=>n??'—').join(' / ')} 次　·　${a.results.join('、')}</p>
  ${a.line?`<p class="p-code">${e(a.test)}　↗　${e(a.line)}</p><pre>${e(a.assertion)}</pre>`:''}
  <a class="p-id" href="${sourceURI(a)}">${a.id}　↗</a></div>`).join('')}
  <p class="p-text">${x.note}</p>`
 }).join('')}
 <div class="p-bottom">${tip('这里选用实际样本说明判定方法。完整分布见上一页。在交互报告点击开发序号，选择“新增测试”，再点击断言即可定位代码。完整 ZIP 还含每轮的测试输出。')}</div>`
}
function methods(d){
 const z=d.total
 const first=d.rows.find(r=>r.variants.some(v=>v.line))??d.rows[0]
 const v=first.variants.find(r=>r.line)
 return `${heading('怎样独立复核本轮结果','本轮使用两个合成 Go 项目和本机回调。原生会话真实执行，工单与错误副本来自本地构造。没有接入生产业务。')}
 ${subtitle('01　开发前固定规则','Go 1.24.3　/　linux/arm64')}
 <p class="p-text">每题各校准正确修复、未修改的初始代码及四种行为回退。另用两个计数器程序确认竞态检测器能区分有锁和无锁的执行。校准用了 ${d.controls.boxes} 个容器。题包、工具、资源、检查和扩量规则在首次开发前封存。</p>
 ${subtitle('02　提交和验收分开','一个独立工作目录对应一次开发')}
 <p class="p-text">${e(d.cli.codex.version)} 和 agy ${e(d.cli.agy.version)}。Gemini 的 ${z.observed} 次会话有型号回传，Codex 的 ${z.n-z.observed} 次按请求记录。每个工具至多三路并行，单次限时 45 分钟。${z.submitted} 份合规提交中有 ${d.uniques} 组不同的变动文件。未挑选最佳成绩。</p>
 <p class="p-text">模型开发结束后，用 ${format(d.boxes)} 个独立断网容器串行验收。普通业务执行 ${z.rounds} 轮，${z.passedRounds} 轮全过。另用 CGO 与 -race 编译，重跑首轮场景。只有实际数据竞争报告计入竞争数，检测范围限于执行路径。</p>
 ${subtitle('03　离线重算','只需要 Node.js 和 Bash')}
 <p class="p-text">完整 ZIP 中的命令会核验文件清单、容器记录、全部提交和评分，再按原始记录重建报表。轻量 Git 检出只含提交、判定摘要和证据索引，使用 check。</p>
 <pre class="p-shell">bash repair/local.sh full
node repair/inspect.mjs ${first.id} overview${v?'\nnode repair/inspect.mjs '+first.id+' test '+v.variant+' 1':''}</pre>
 <p class="p-hash">冻结输入　SHA-256<br>${d.config}<br>样本证据　SHA-256<br>${d.root}</p>
 ${block('仍然没有测到什么','两份工程分别有 787 和 606 行 Go 源码。尚未验证数千行工程中的跨模块排查、多实例数据库事务或混合版本迁移。业务通过率封顶，不能用本次结果给所有模型排名。')}
 <div class="p-bottom">${tip(`<a href="${download}">下载 PDF、离线交互报告、CSV 和完整 ZIP ↗</a>　　　　<a href="${tag}/repair/protocol.md">阅读冻结协议 ↗</a><br>访问 GitHub 链接需要原私有仓库权限。原始会话对话和账号信息不入包。`)}</div>`
}
export function paper(d){
 const parts=[['本轮结论',first(d)],['低档与高档',timing(d)],...tasks.map(k=>[objects[k].code+'　/　'+names[k],ticket(d,k)]),
  ['新增测试',coverage(d)],['逐份复核',storiesPage(d)],['方法与边界',methods(d)]]
 const no=i=>String(i).padStart(2,'0')
 return parts.map(([k,s],i)=>`<div class="page">
 <div class="p-head"><span><i></i> 后端工程实测　/　v${d.version}</span><b>${k}</b></div>
 <div class="p-body">${s}</div>
 <div class="p-foot"><span>${d.phase==='pilot'?'试跑预览':'存量项目排障'}　　 /　　 ${d.date}</span><strong>${no(i+1)}　/　${no(parts.length)}</strong></div>
 </div>`).join('\n')
}
