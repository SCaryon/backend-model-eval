import {dec,labels,yes} from './data.mjs'
import {thousands as num} from './story.mjs'
const h=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const tab=(head,rows,cls='')=>`<table class="${cls}"><thead><tr>${head.map(c=>'<th>'+c+'</th>').join('')}</tr></thead><tbody>${rows.map(r=>'<tr>'+r.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')}</tbody></table>`
const intro=(k,title,sub)=>`<div class="kicker">${k}</div><h1>${title}</h1><p class="stand">${sub}</p>`
const block=(title,text,cls='')=>`<div class="block ${cls}"><b>${title}</b><p>${text}</p></div>`
const duo=(a,b)=>`<div class="pairgrid">${a}${b}</div>`
const box=(title,text)=>block(title,text,'tile')
const aside=(title,text)=>block(title,text,'aside')
const span=(v,max)=>`<b>${v}</b><span class="light"> / ${max}</span>`
const bar=(n,max)=>`<span class="gauge"><i style="width:${(n/max*100).toFixed(2)}%"></i></span>`
const sec=v=>dec(v)+' 秒'
const key=(d,i,topic,body,last)=>`<div class="page"><div class="p-head"><div><i></i> 后端模型评测　 /　 离线交付台</div><span>${topic}　　${d.tag}</span></div><div class="p-body">${body}<div class="p-last">${last}</div></div>
 <div class="p-foot"><span>本地合成业务　·　实际模型开发与验收　 /　 ${d.date}</span><b>0${i}　 /　 07</b></div></div>`
export function paper(d,st,review){
 const t=d.total,x=d.x
 const pages=[]
 const page=(topic,body,last)=>pages.push(key(d,pages.length+1,topic,body,last))
 page('结论',`
 <div class="cover"><div class="kicker">存量工程排障　/　四档独立开发</div><h1>同一张工单，四档都交付了</h1><p>换成相邻故障后，新增测试的检出能力出现差距。</p>
 <div class="numbers">${[['12 / 12','主交付与竞态通过'],['72 / 72','六种回退纠错后检出'],['101 / 144','相邻回退检出 · 探索']].map(([n,title])=>`<div><strong>${n}</strong><span>${title}</span></div>`).join('')}</div></div>
 <p class="stand">让四个档位接手同一个 3,260 行的 Go 项目，修复离线展板换展时漏件、重投和续页的问题。每档独立开发三次，随后在断网容器逐份验收。</p>
 <h2>完成同一份交付，花了多久</h2>
 ${tab(['模型档位','交付与竞态','开发中位用时','相邻检出¹'],d.profiles.map(p=>[p.label,span(p.ready,3),bar(p.seconds,Math.max(...d.profiles.map(r=>r.seconds)))+sec(p.seconds),span(p.near,36)]),'price')}
 <p class="fine">¹ 相邻检出是事后追加的 12 种回退 × 每档 3 份测试。正式交付结果独立保留。</p>
 ${block('先看交付',st.speed+st.timeText)}
 ${block('再看后续维护','相邻回退检出数方面，Astra 从 Low 的 33 项升至 High 的 36 项，Neon 从 11 项升至 21 项。对同样的六个已知问题，修正参考后四档全部检出。')}
 ${block('旧题复测','v1.4.0 的 24 份原提交通过扩展验收。新题也已封顶，未再启动另外 15 档。')}
 `,aside('如何看待这轮差异','四档只做了同一张工单。每次开发共享本机资源，两个系列使用不同原生客户端。交付、测试和用时应分开看，不能据此给模型排总榜。'))
 page('业务现场',`
 ${intro('01　/　交接链路','展板还差两张，下一页从哪里接','市集终端分趟接收作品。策展人继续编辑、展板关机重开时，终端仍须收齐原清单。未完成交接之前，屏幕应保持上一次完整内容。')}
 <div class="process">${[['编辑器','核对代数与整批回执'],['策展电脑','保留历史并制作清单'],['离线终端','核对顺序，收齐再显示']].map(([a,b],i)=>`<div><small>0${i+1}</small><b>${a}</b><p>${b}</p></div>`).join('')}</div>
 <h2>原工程在哪里出错</h2>
 ${tab(['首个检查点','回放情形','原工程返回','预期结果'],st.cases.map(c=>[`<code>${c.id}</code>`,labels[c.key],`<span class="bad">${c.before}</span>`,`<strong>${c.after}</strong>`]),'traces')}
 <p class="fine">表中取未修复工程第一轮的六段实际返回。每一行都是独立检查场景，作品号和版本号不能跨行拼接。</p>
 ${block('为什么会漏件','在 page-006 中，一页只取三张。同一批还有未发完的作品，游标却直接跳到下一版。正确实现必须同时记住版本号与批内位置。作品 4、5、6 才是这一页的内容。')}
 ${block('怎样避免双方一起算错','独立程序保存完整历史和每次编辑的快照，再从展区内外的变化计算交付清单。它还会在交接途中检查屏幕、暂存量、回执以及最终显示。')}
 `,aside('证据入口','离线交互报告的“故障现场”保留了六个例子的输入、原始响应和预期。Git 中的 runs/lab-150/examples.json 也可直接查看。'))
 page('参考纠错',`
 ${intro('02　/　单独复核','一份新增测试发现了参考实现的遗漏','Astra Low 第 2 份测试在自己的修复上通过，移植到参考实现后却连续三次失败。回查产品文档和解码代码，两个问题都出在参考实现。')}
 ${duo(box('旧端 · 相册项','旧游标用字符串数组。相册项传入 null 时，参考实现沿用了空字符串，继续翻页。约定要求拒绝这份记录。'),box('新端 · 起点字段','起点 Base 可以是 0，但必须提供。参考实现把缺少该字段也当成 0。少了起点的续页记录仍被接受。'))}
 <h2>同样的两种输入，逐份重放</h2>
 ${tab(['模型档位','旧端正确处理','新端正确处理','两项均通过','六项纠错后'],d.profiles.map(p=>[p.label,span(p.classic,3),span(p.modern,3),span(p.clean,3),span(p.caught,18)]))}
 <p class="fine">每轮用两个合法记录夹住一个损坏记录，旧端和新端分开。通过要求三轮普通与一次竞态运行都正确。所有提交均能处理夹在前后的合法记录。</p>
 ${block('原始证据保留','原先 72 项移植判定中，66 项稳定检出。正常对照在上述提交中失败，另 6 项当时无法判定。首次运行的输入、日志和分数均保留。')}
 ${block('修正参考后重新验证','只修正独立参考副本，并将全部 12 份新增测试再移植一次。正常对照都通过，原六种回退合计检出 72/72。模型代码没有改动。')}
 ${block('附加检查的边界','两种格式检查是在测试暴露问题后才追加的。只有 3 份实现同时通过这两项。这说明原来的 12/12 没有覆盖到全部格式约定。')}
 `,aside('原始断言','在 astra63-low-desk-2 的 handoff_test.go 第 197 至 213 行可以核对这两个输入和预期错误。对照结果见 regressions.csv 和 cursors.csv。'))
 page('测试移植',`
 ${intro('03　/　事后探索','换一处行为，测试还能挡住回退吗','每个主题再选两种产品文档已经约定的行为。每次仅改变一个行为，将新增测试移到独立实现上。表中数字为三份提交中稳定检出该回退的份数。')}
 ${tab(['相邻回退','Astra Low','Astra High','Neon Low','Neon High','合计'],d.nearby.map(v=>[v.name,...v.totals.map(n=>`<span class="heat h${n}">${n}</span>`),span(v.caught,12)]).concat([['稳定检出项数',...d.profiles.map(p=>span(p.near,36)),span(t.near,144)]]),'gridscore')}
 <p class="fine">稳定检出 101 项，未触发 41 项，触发后仍通过 1 项，触发不稳定 1 项。全部 144 项都已保留，未用运行超时或程序崩溃作为检出证据。</p>
 ${block('版本号没变，屏幕却可能提前变了','Astra Low 第 2 份在暂存时只核对显示版本，三轮各触发两次都没有发现内容提前变化。Astra High 第 2 份同时核对已显示的作品，三次都能报错。')}
 ${block('取消接收不等于清空旧展板','只有 4 份能发现取消暂存时误删上次展板。新交接已经结束后才执行取消，无法覆盖接收到一半时的恢复行为。')}
 `,aside('判定范围','追加的 12 项在首次结果可见后设计，单独作为探索。不能把它们补记成最初的盲测分数。每次触发数按整套测试统计。'))

 page('开发成本',`
 ${intro('04　/　逐份数据','升档后，多花的时间换来了什么','在本题，12 份提交都通过三轮普通验收和竞态版。下表保留每次独立开发的时间与改动。相邻回退一栏仅用于探索。')}
 ${tab(['模型档位','序号','开发秒','实现 + / −','测试行','输出量','相邻回退'],d.rows.map(r=>[r.label,r.n,dec(r.seconds),r.added+' / '+r.deleted,num(r.tests),num(r.output),span(r.nearCount,12)]),'runs')}
 <p class="fine">实现改动按新增行与删除行分别列出。测试行只计新增的外部测试。输出量来自各工具的 output_tokens，不能按两个客户端之间的差异换算费用。</p>
 <h2>同系列内比较中位数</h2>
 ${tab(['模型系列','用时 High / Low','输出量比','实现改动行','测试行','相邻检出'],d.pairs.map(p=>[p.name,dec(p.seconds,2)+' 倍',dec(p.output,2)+' 倍',p.low.lines+' → '+p.high.lines,p.low.tests+' → '+p.high.tests,p.low.near+' → '+p.high.near]))}
 <p class="fine">箭头从 Low 指向 High。相邻回退每档 36 项。限时 45 分钟，计时含等待与自测。</p>
 ${block('工单扩大了，改动仍集中','12 份都修改了手写参考修复涉及的 5 个原文件。还有 6 份改了游标解析。已完成交付的样本中，实现改动的中位数为 25 至 58 行，包含格式调整。')}
 `,aside('读表提醒','同一工具和任务下，High 的测试行数与相邻检出数都增加了。这组数字无法单独说明多写测试就是检出数增加的原因。'))
 page('原提交复测',`
 ${intro('05　/　独立的补充实验','旧题推到更长历史，24 份仍通过','直接还原 v1.4.0 的提交，在原先公布的工作量范围内更换外部观察程序。没有额外开发请求，没有改变原成绩。')}
 ${duo(box('作品 · 5,016 次读取','每轮 300 件作品，连续 256 版。并发读取方增至 32 个，检查撤回再发布、成员变化、旧游标、导出与缓存。'),box('订阅 · 9,036 个检查点','15 代旧会话仍在收尾时注册第 16 代。另核对 2,000 条投递，并让 64 个发送方与停止、退出同时开始。'))}
 <h2>每题每档，三份原提交分别核对</h2>
 ${tab(['原工单','模型档位','上版','三轮均过','竞态通过','两项都过'],x.tasks.flatMap(a=>d.profiles.map(p=>{
   const rows=x.rows.filter(r=>r.task===a.task&&r.profile===p.id)
   return [a.name,p.label,...['old','primary','racePass','ready'].map(k=>span(rows.filter(r=>r[k]).length,3))]
 })),'oldruns')}
 <p class="fine">作品统计读取响应，订阅统计状态检查点。两者的观测量仅包含三轮普通验收，竞态版另算。两种单位不同，不能合并为同一指标。</p>
 ${block('如何确认验收程序能够发现问题','先检查两个正确实现、两个原始项目和八个已知单项回退。正确实现全部通过，其余版本都留下连续三轮重复出现的不符。之后才固定规则并复测 24 份提交。')}
 `,aside('证据边界','这是在原结果已知后设计的场景扩展。结果说明这些提交经受住了本次新增条件，不能推广到任意生产负载。旧样本明细见 extension.csv。'))
 page('方法与证据',`
 ${intro('06　/　复算指南','从报告追到每一次运行','这套评测用模拟的业务场景和实际的模型提交。每份开发独立使用新的工作目录。没有重发、替模型修复或挑选最佳答案。')}
 ${duo(box('开发工具',`${d.cli.codex.version} 与 agy ${d.cli.agy.version}。Gemini 有 6 份回传型号。Codex 6 份按请求记录，未观察到换型。`),box('运行配置','Go 1.24.3，linux/arm64，2 核。普通运行 192 MiB，竞态版 768 MiB。每个容器独立建立，断网并按顺序运行。'))}
 <h2>本轮原始记录</h2>
 ${tab(['阶段','校准运行','提交运行','合计'],[['旧题复测',48,96,144],['新工单',61,312,373],['纠错及事后诊断',70,732,802],['总计',179,'1,140','1,319']])}
 <p class="fine">另保存 71 份构建记录。新工单每轮有 823 个检查点、1,133 次观测。每份新增测试移植到独立实现，通过正确对照后，要在三次回退中都触发并出现相同失败位置，才算稳定检出。</p>
 <h2>在项目根目录核对</h2>
 <div class="commands"><div><code>bash lab/local.sh check</code><span>核对轻量版和汇总</span></div><div><code>bash lab/local.sh inspect example page</code><span>查看跨页实例</span></div><div><code>bash lab/local.sh full</code><span>在完整发布包中重判</span></div></div>
 <div class="keyset">${[['试跑配置 SHA-256',d.config],['新工单记录摘要',d.proof],['纠错与诊断摘要',d.followup]].map(([k,v])=>`<div>${k}<code>${v}</code></div>`).join('')}</div>
 `,aside('下一次评测',review.next))
 return pages.join('\n')
}
