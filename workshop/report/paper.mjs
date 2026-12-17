import {link,release,dec,sourceLink,probeLabels} from './data.mjs'
import {short,ratio,rate,sign,num,illustration,exampleText} from './story.mjs'
const h=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const tab=(head,body,cls='')=>'<table class="'+cls+'"><thead><tr>'+head.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+body.map(row=>'<tr>'+row.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table>'
const title=(k,x,p)=>'<div class="kick">'+k+'</div><h1>'+x+'</h1><p class="lead">'+p+'</p>'
const info=(x,s,c='')=>'<div class="passage '+c+'"><b>'+x+'</b><p>'+s+'</p></div>'
const pair=(x,y)=>'<div class="dual">'+x+y+'</div>'
const tile=(k,s,c='')=>info(k,s,'tile '+c)
const note=s=>'<p class="fine">'+s+'</p>'
const tip=(x,s)=>info(x,s,'tip')
const val=(v,k)=>'<div><b>'+v+'</b><span>'+k+'</span></div>'
const figures=(...a)=>'<div class="numbers">'+a.join('')+'</div>'
const bar=(x,n)=>'<span class="fill"><i style="width:'+(n>0?x/n*100:0).toFixed(2)+'%"></i></span>'
const duo=(x,y)=>x+'<span class="arrow"> → </span><strong>'+y+'</strong>'
const sub=s=>'<h2>'+s+'</h2>'
const code=s=>'<code>'+h(s)+'</code>'
const order=r=>r.name.includes('Astra')?'Astra':'Neon'
const tierLine=t=>[short(t.profile),t.complaint+'/3',t.primary+'/3','<strong>'+t.ready+'/3</strong>',t.valid+'/3',ratio(t.med.caught,8),dec(t.med.seconds)]
function cover(d,s){
 const p=d.pilot
 return '<div class="cover"><div class="kick">工程维护实验　/　四档试跑</div><h1>修完眼前的 Bug，<br>测试还守得住吗？</h1><p>'+s.first+'</p>'+
 figures(val(p.complaint+'/36','通过投诉现场'),val(p.ready+'/36','完整交付'),val(ratio(p.all,p.valid),'有效测试中八项全检出'))+'</div>'+
 sub('同一项目，三张独立工单')+tab(['工单','现场通过','完整交付','八项全检出','扩量决定'],d.work.map(w=>[w.code+'　'+w.title,w.pilot.complaint+'/12',w.pilot.ready+'/12',ratio(w.pilot.all,w.pilot.valid),w.gate.expand?'扩至 19 档':'保留四档']))+
 info(s.verdict,s.second)+info('未来若改坏相邻逻辑，测试会发现吗？',s.quality+' '+s.direct)+
 tip('先看试跑，再看扩量',s.expansion+' 原定完整交付 '+d.total.ready+'/'+d.total.n+'。两项事后复核分别见第 9 和第 12 至 13 页，均不改变选题。')+
 note('每张工单均由 GPT-6.3 Astra 与 Gemini 4 Neon 的 Low、High 各独立开发三次。工单为合成场景，开发、编译、验收均为实际执行。结果只描述这组样本，不能估算线上事故率。')
}
function comparisons(d,s){
 const o=s.ready
 return title('01　/　相同工具与工单','从 Low 调到 High，交付多了几份？','按同一张工单、同一系列对比。每格从左到右是 Low 和 High。交付按三次中成功的份数计算，时间与测试检出取各自的中位数。')+
 figures(val(o.up+' 组','High 多交付'),val(o.same+' 组','交付持平'),val(o.down+' 组','High 少交付'))+
 sub('六组同题比较')+tab(['系列 / 工单','完整交付','用时（秒）','时间倍数','检出 / 8','相邻检出'],s.pairs.map(p=>{
  const a=p.low,b=p.high,n=d.work.find(w=>w.task===p.task).near
  return [order(p)+' · '+p.order,duo(a.ready,b.ready),duo(dec(a.med.seconds,0),dec(b.med.seconds,0)),rate(p.duration),duo(a.med.caught??'—',b.med.caught??'—'),duo(ratio(a.med.adjacent,n),ratio(b.med.adjacent,n))]
 }))+
 note('Astra 指 GPT-6.3 Astra，Neon 指 Gemini 4 Neon。时间倍数为两档中位数相除。相邻列单列原始项目里没有的回退，前两题各 3 种，第三题 5 种。换机题的 Neon High 仅两套有效，该组不进入检出差比较。')+
 sub('如何理解 High 的额外投入')+
 info('开发用时',s.second)+info('回归测试',s.third+' 只有双方均有三套有效对照的组合才比较检出差。')+
 tip('交付和测试回答两个问题','交付检查这次有没有修好。检出数衡量以后改坏一处时，新增测试能否报警。')
}
function sheet(d,w,z,i){
 const s=z.scene,a=w.pilot
 const tr=w.tiers.filter(t=>t.phase==='pilot')
 return title('0'+(i+2)+'　/　'+w.code+'　'+w.title,s.title,s.intro)+
 '<div class="steps">'+[s.a,s.b,s.c].map((x,j)=>'<div><b>0'+(j+1)+'</b> '+x+'</div>').join('')+'</div>'+
 pair(tile('原工程 · '+w.point,s.before,'warm'),tile('独立修复 · 同一检查点',s.after))+
 note(s.effect+' 上面展示的是两份校准副本第一轮的响应。')+
 sub('四档在这张工单上的表现')+tab(['档位','现场','主交付','完整交付','有效对照','检出中位','秒'],tr.map(tierLine))+
 note('各档三次。检出只取有效对照的中位数。每轮共 '+num(w.meta[0].checks)+' 个检查点，其中 823 个检查原功能。每轮安排 '+w.meta[0].restarts+' 次从存档启动新进程。')+
 info('现场通过 '+a.complaint+'/12，完整交付 '+a.ready+'/12',z.main)+
 info('把新增测试移到另一份实现',z.near)+
 tip(w.gate.expand?'达到门槛，追加 45 次开发':'保留首轮四档',h(z.gate))+
 note('复核样例　'+code('bash workshop/local.sh inspect example '+w.task))
}
function regressions(d,s){
 const p=d.pilot
 const list=d.work.flatMap((w,i)=>s.detail[i].list.filter(x=>x.adjacent).map(v=>{
  const x=v.pilot
  return [w.title,v.short,bar(x.caught,w.pilot.valid)+ratio(x.caught,w.pilot.valid),x.untouched,x.missed,x.review]
 }))
 return title('05　/　测试移植','修复后再改坏一处，测试能否报警？','只保留模型新增的测试。先让它们在独立的正确副本上通过，再让每个副本只改变一种行为。下表只列原工程里没有的 11 种相邻回退。')+
 figures(val(ratio(p.near,p.adjacentMax),'相邻回退稳定检出'),val(ratio(p.checks-p.near,p.possible-p.adjacentMax),'原有问题稳定检出'),val(p.valid+'/36','通过正常对照'))+
 sub('各项的分母均来自本题有效对照')+
 tab(['工单','回退','稳定检出','未触发','触发未检出','待复核'],list,'compact')+
 note('数字是独立提交的份数。每项在每份测试上重复运行三次，最多计一次。对照异常或不能构建单独留档，不并入漏检。')+
 pair(tile('未触发','三次测试都通过，但没有一次走到被改变的行为。补测试时先让那条路径实际发生。'),tile('触发未检出','三次都经过改变的行为，测试仍然通过。下一步要核对断言具体检查了哪些输出。','warm'))+
 info('证据要求','稳定检出要求三次都触发，并且同一测试的同一位置三次失败。运行超时、程序异常或证据不一致归待复核。触发计数来自整套测试，单个断言的因果关系需要结合源码判断。')
}
function cost(d){
 const rows=d.tiers.filter(t=>t.phase==='pilot')
 return title('06　/　单独看开发成本','时间、输出量与代码改动','每行包含三次独立开发。表内各列分别取中位数，未必来自同一份提交。输出量和输入量保留客户端自己的 token 口径。')+
 tab(['工单','档位','开发秒','输入量','输出量','实现行','测试行'],rows.map(t=>[
  d.work.find(w=>w.task===t.task).title,short(t.profile),dec(t.med.seconds),num(t.med.input),num(t.med.output),num(t.med.lines),num(t.med.tests)
 ]),'cost')+
 info('实现和测试分开计','实现按文件逐行对齐，新增与删除相加。一行被改写可产生一增一删。新增测试按实际加入的测试行计数，代码量不参与交付评分。')+
 info('相同工具内看差值','开发上限 45 分钟，包含工具等待和自测。每个客户端最多同时开发三份，计时会受同机负载影响。用量可能包含模型思考与缓存字段，不能按列直接换算两家的费用。')+
 tip('可追溯到单次开发','完整 CSV 保存输入、输出、用量原始字段、增删行数、耗时和全部提交编号。打开离线报告的「逐题看证据」，点选任一编号可看每个文件的提交版和逐行对比。')
}
function evidence(d){
 const k=illustration(d)
 const {x,y,pass,skip,w,v}=k
 const [file,n]=pass.line.split(':')
 return title('07　/　对照一个具体样例',exampleText.title,exampleText.intro)+
 pair(tile('Low · 以原先读数为准',exampleText.low,'warm'),tile('High · 先写明正确值',exampleText.high))+
 sub('同一项的三次移植结果')+tab(['提交','第 1 次','第 2 次','第 3 次','结论'],[[x,pass],[y,skip]].map(([r,c])=>[short(r.profile)+' · '+r.n,...c.results,probeLabels[c.state]]))+
 info('稳定检出的提交',code(x.id)+'<br>触发次数 '+pass.hits.join(' / ')+'。连续三次记录到 '+code(pass.test)+' 在 <a href="'+sourceLink(x.id,file,n)+'">'+code(pass.line)+'</a> 失败。')+
 info(probeLabels[skip.state]+'的提交',code(y.id)+'<br>触发次数 '+skip.hits.join(' / ')+'。'+'在 <a href="'+sourceLink(y.id,'shift_test.go',134)+'">shift_test.go 第 134 行</a> 读取当前结果，第 149 行将新结果与留存的读数比较。')+
 sub('怎样核对这组证据')+
 '<p>在离线报告的「'+w.title+'」中选择「'+v.name+'」对应的格子，点行号查看源码。完整 ZIP 还可查原始输出，末尾的数字代表轮次。</p>'+
 '<pre>'+h([x,y].map(r=>'bash workshop/local.sh inspect '+r.id+' '+v.key+' 1').join('\n'))+'</pre>'+
 note(exampleText.note)
}
function review(d){
 const a=d.review
 const results=a.perTier.map(g=>{
  const rows=a.rows.filter(r=>r.profile===g.profile)
  const group=k=>rows.map(r=>r[k]??'—').join('　')
  return [short(g.profile),group('before'),group('after'),g.ok+'/3',g.rejected+'/3']
 })
 return title('补充复核　/　C-211','交接条上的一个换行，谁判断错了？',a.summary.problem)+
  pair(tile('解码后的 JSON', '字段之间允许空白。只要编码文本合规，排过版的 JSON 也应能读回。'),tile('编码本身','编码文本里夹入一个回车或换行，应返回 ErrCursor。原参考实现把它忽略了。','warm'))+
  sub('同一批源码，修正参考副本后重新验收')+
  tab(['档位','原检出 / 8','修正后检出 / 8','正常与合法空白','拒收编码层换行'],results)+
  note('检出数依次为本档第 1、2、3 次开发的成绩。横线表示对照无效。右侧两列检查提交的实现，数字为三轮都通过的份数。')+
  info('修正参考副本，重新移植测试',a.answer)+
  info('八项全中仍可能漏掉什么？','Neon Low 的三套测试都能检出原定的八项回退，三份实现却每轮都接受了四种异常交接条。')+
  tip('为什么不重算扩量资格？','新检查是在读到提交后才设计的。复用原代码，单列结果，保留原判与扩量决定。')+
  note('第一条命令查失败响应摘录，后两条在完整 ZIP 内对照同一套测试修正前后的输出。')+
  '<pre>bash workshop/local.sh inspect follow-neon-low-migrate-1 samples\nbash workshop/local.sh inspect '+a.origin+' control 1\nbash workshop/local.sh inspect follow-'+a.origin+' control 1</pre>'
}
function extraPages(d,w,s){
 const group=w.tiers
 return [title('追加　/　'+w.code,'19 档原判 · '+w.title,'本题保留 12 份试跑，再加 45 份。原移植工具影响了部分子进程，以下保留原判。工具修正后的 57 份同条件复核另列。')+
 tab(['档位','现场','主交付','完整交付','有效对照','检出中位','秒'],group.map(tierLine),'compact')+
 note('6.2 与 6.3 分别指 GPT-6.2 Astra、GPT-6.3 Astra。Neon 与 Carbon 均为 Gemini 4。原有四档为 6.3 与 Neon 的 Low 和 High。')+
 tip('只看新增的 15 档',s.expanded.more+' '+s.expanded.focus),
 title('追加　/　'+w.code,'同档换版 · '+w.title+'（原判）','第一张表按 GPT-6.3 Astra 减去 GPT-6.2 Astra 计算，第二张表按 High 减去 Low 计算。倍数按同一方向相除。双方各有三套有效对照时才列检出差，修正工具后的比较见第 13 页。')+
 tab(['档位','批次','交付差','检出差','相邻差','耗时倍数','输出倍数'],w.pairs.filter(p=>p.type==='version').map(p=>[short(p.a).replace('6.2 ',''),p.phases[0]===p.phases[1]?'同批':'跨批',sign(p.ready),sign(p.complete?p.caught:null),sign(p.complete?p.adjacent:null),rate(p.duration),rate(p.output)]))+
 sub('同系列从 Low 到 High')+
 tab(['系列','交付差','检出差','相邻差','耗时倍数','输出倍数'],w.pairs.filter(p=>p.type==='effort').map(p=>[p.left.replace(' Low',''),sign(p.ready),sign(p.complete?p.caught:null),sign(p.complete?p.adjacent:null),rate(p.duration),rate(p.output)]))+
 info('六组同档换版观察',s.expanded.result)+
 tip('读数边界','样本量很小，不能从一次多交付或少交付推断版本稳定进步或退步。用时和客户端用量仅反映这次执行。详细改动量见 comparison.csv。')]
}
function processPages(d,s){
 const r=d.recovery
 return [title('统一复核　/　R-407','工具先读走了测试要交接的数据',r.issue)+
  tip('只改测试入口',r.fix)+
  sub('19 个档位全部使用同一套修正工具')+
  tab(['档位','原有效','复核有效','八项全中','检出中位','相邻中位','取消保展','保留旧作'],r.tiers.map(g=>[
   short(g.profile),g.before+'/3',g.valid+'/3',ratio(g.all,g.valid),ratio(g.mid,8),ratio(g.adjacent,3),ratio(g.abandon,g.valid),ratio(g.retain,g.valid)
  ]),'compact')+
  note('复核中位数要求本档三份均可评分。最后两列按有效套数统计两种相邻行为。'+r.result),
  title('统一复核　/　新旧模型','排除工具干扰后，同档换版有何变化？',r.matched)+
  sub('GPT-6.2 → GPT-6.3 Astra　/　每档三份原提交')+
  tab(['档位','全部检出 / 8','相邻检出 / 3','检出中位差','用时倍数'],r.versions.map(z=>[
   short(z.a).replace('6.2 ',''),duo(z.old??'—',z.current??'—'),duo(z.oldNear??'—',z.newNear??'—'),sign(z.diff),rate(z.seconds)
  ]))+
  note('前两列按每套测试的检出中位数比较。用时倍数沿用真实开发记录。Low 和 High 属于跨批次比较，其余四组在追加批次内完成。')+
  info('两项选择依据',r.more)+
  info('回看试跑的四档',s.pairedReview.detail+' '+s.pairedReview.note)+
  note('在完整 ZIP 中运行以下两条命令，可核对旧工具和修正后工具的标准输出。')+
  '<pre>bash workshop/local.sh inspect astra62-high-restore-1 control 1\nbash workshop/local.sh inspect relay-astra62-high-restore-1 control 1</pre>'+
  tip('事后复核的边界','57 份代码和测试均未修改，也没有新增开发样本。补充复核有 '+r.changes+' 份完整交付结果发生变化。原判、原扩量决定和补充读数分别归档。')+
  note('<a href="'+link+'workshop/relay/README.md">子进程复核原理</a>　 /　 <a href="'+link+'reports/workshop-160/recovery.csv">逐份核对记录</a>')]
}
function method(d){
 const t=d.totals
 return title('方法与复算','如何从原始输出重建这份报告','规则、任务材料、校准结果和开发计划在第一份请求发出前固定。所有工单都是本地合成业务。')+
 info('01　发放独立工程','三个起始版本分别有 3,273、3,312、3,331 行 Go。每次只发一个项目、一张工单、现场记录、产品文档和历史测试。没有完整思考过程，按公开接口的实际修复结果判断。')+
 info('02　先验证验收器','33 个配置先校准，手写测试稳定检出 24/24 种回退。每次外部验收都包含上一版的 823 个检查点。恢复用新进程读取已保存的存档，不覆盖突然掉电时写盘是否原子。')+
 info('03　交付与竞态','主交付要求合规提交、构建成功、七个已有测试和至少一个新增测试通过，三轮业务全部通过。完整交付还要求竞态版业务通过且没有数据竞争报告。go vet 单列，竞态检查限于实际调度。')+
 info('04　按题确定扩量','工具记录须完整，且至少有一份完整交付。两档交付相差至少两份，较低档至少两份在同一检查点各错三轮，才按交付差扩量。若全部交付且正常对照均有效，同一对档位须在至少两种相邻回退上同向出现 3/3 对 0/3。')+
 sub('离线复算')+
 '<p>下载 <a href="'+release+'">GitHub 发布页</a> 中的完整 ZIP 并解压，在项目根目录使用 Node.js 运行。无需模型账号或 Docker。</p><pre>bash workshop/local.sh check\nbash workshop/local.sh full\nbash workshop/local.sh inspect example receipt</pre>'+
 note('含补充复核，校准和验收合计 '+num(t.containers)+' 个运行容器、'+num(t.builds)+' 份构建记录、'+num(t.files)+' 份原始记录。Codex 未回传型号时按请求记录。硬件平台 linux/arm64，Go 1.24.3。')+
 note('协议与输入清单 SHA-256<br>'+code(d.config))+
 note('<a href="'+link+'workshop/protocol.md">冻结规则</a>　 /　 <a href="'+link+'reports/workshop-160/README.md">详细报告</a>　 /　 <a href="'+link+'runs/workshop-160/decision.json">扩量证据</a>')
}
export function paper(d,s){
 const pages=[cover(d,s),comparisons(d,s),...d.work.map((w,i)=>sheet(d,w,s.detail[i],i)),regressions(d,s),cost(d),evidence(d),review(d),...d.work.filter(w=>w.gate.expand).flatMap(w=>extraPages(d,w,s)),...processPages(d,s),method(d)].filter(Boolean)
 const tag=n=>String(n).padStart(2,'0')
 return pages.map((x,i)=>'<div class="page"><div class="folio"><b>后端模型评测　/　'+d.tag+'</b><span>工程维护实验　·　展览管理系统</span></div><div class="bodycopy">'+x+'</div><div class="folio foot"><span>本地合成工单　/　真实开发与验收</span><b>'+tag(i+1)+'　/　'+tag(pages.length)+'</b></div></div>').join('')
}
