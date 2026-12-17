import {label,sourceLink,link,assets,release,dec,yes,caseNames,labels,probeLabels,groups} from './data.mjs'
import {thousands,fmtRatio,narrative} from './story.mjs'
import {glossary} from './csv.mjs'
import {tag,root,official} from '../common.mjs'

const table=(head,rows)=>['| '+head.join(' | ')+' |','| '+head.map(()=>'---').join(' | ')+' |',...rows.map(row=>'| '+row.join(' | ')+' |')].join('\n')
const sample=r=>'['+r.label+' · '+r.n+'](#'+r.id+')'
const reference=(id,loc)=>{
 const [path,line]=loc.split(':')
 return '['+loc+']('+sourceLink(id,path,line)+')'
}
const tagLink=(file,name)=>'['+name+']('+assets+'/'+file+'-'+tag+'.'+(file==='benchmark'?'pdf':'html')+')'
export function abstract(d,review){
 const story=narrative(d),t=d.total
 return `## ${tag} · 离线交付台与旧题复测 · ${d.date.replace('-',' 年 ').replace('-',' 月 ')} 日

**[查看完整报告](reports/lab-150/README.md)**　${tagLink('dashboard','离线交互版')}　${tagLink('benchmark','PDF')}　[完整包与九张表](${release})　[试跑协议](lab/protocol.md)

**${story.title}。** ${story.summary} 本轮使用本地合成项目，模型实际开发。每档三次独立作答，未扩到其他档位。

${table(['模型档位','交付与竞态','原六项复核','开发中位用时','追加格式两项均通过','相邻回退检出（探索）'],d.profiles.map(p=>[p.label,p.ready+'/3',p.caught+'/18',dec(p.seconds)+' 秒',p.clean+'/3',p.near+'/36']))}

${story.speed}${story.conclusion}${story.timeText} [查看同系列对照](reports/lab-150/effort.csv)

${review.short} [查看追加诊断](reports/lab-150/neighbors.csv)

**参考实现纠错。** ${review.correction} [复核方法](lab/extra/README.md) · [两类格式记录](reports/lab-150/cursors.csv)

[起始项目](lab/desk)的 32 个 Go 文件共 3,260 行，含 206 行历史测试。可修改的实现有 1,885 行。旧题使用原来的 24 份提交，扩展读取历史、并发和连续切换订阅，原成绩保留。[旧题复测记录](reports/lab-150/extension.csv) · [六个现场样例](runs/lab-150/examples.json) · [离线核对](lab/README.md)`
}
export function markdown(d,review){
 const st=narrative(d),t=d.total
 const issues=d.diagnoses.filter(v=>v.state!=='caught')
 return `# 离线交付台 · 四档模型排障试跑

${tag} ｜ ${d.date} ｜ 本地合成工程，真实模型开发与验收 ｜ [返回项目](../../README.md)

${tagLink('dashboard','下载离线交互报告')}　${tagLink('benchmark','下载印刷版')}　[完整证据包](${release})　[工单](../../lab/desk/TASK.md)　[试跑协议](../../lab/protocol.md)　[离线复算](../../lab/README.md)

## ${st.title}

${st.summary} ${st.conclusion}${st.timeText}

**${st.speed}** ${st.strict} 这些比较只描述这一次同题试跑。每档只有三份独立开发，三个普通验收轮次都使用同一份代码。

${table(['模型档位','主交付','竞态版','两项都过','六项全检出','稳定检出','开发中位秒','三次范围（秒）','实现改动行¹','新增测试行¹'],d.profiles.map(p=>[p.label,p.primary+'/3',p.race+'/3',p.ready+'/3',p.all+'/3',p.caught+'/'+p.judged,dec(p.seconds),dec(p.min)+'–'+dec(p.max),p.lines,p.tests]))}

¹ 行数取三次中位数。实现改动为增加行与删除行之和，含格式调整。新增测试单列。主交付含通过历史测试及至少一个新增测试和全部三轮普通验收。竞态版同时核对业务响应与 Go 竞态报告。新增测试能否检出六种后续回退单独列出。

## 哪些故障修好了，哪些测试能防止它复发

下表来自[原工程第一次普通验收的实际返回](../../${root}/examples.json)。分组通过要求三轮都没有不符或缺项。稳定检出要求把新增测试放在独立实现上重复运行。一次错误可能影响后续很多响应，按故障类型解释。

${table(['现场故障','原工程首处不符','正确行为','分组通过','测试检出','检查点'],st.cases.map(c=>[c.title,c.before,c.after,c.complete+'/'+t.n,c.caught+'/'+c.total,'\u0060'+c.id+'\u0060']))}

${st.tests}

**参考实现纠错。** ${review.correction} [原判与纠错后逐项对照](regressions.csv)

## 追加诊断发现了哪些差异

${review.short} ${review.caution}

${table(['模型档位','旧端格式','新端格式','两项均通过','相邻回退检出','每次开发检出数（满 12）'],d.profiles.map(p=>[p.label,p.classic+'/3',p.modern+'/3',p.clean+'/3',p.near+'/36',d.rows.filter(r=>r.profile===p.id).map(r=>r.nearCount).join(' / ')]))}

${review.cursor} [两项原始判定](cursors.csv)　[纠错与追加协议](../../lab/extra/README.md)

${table(['相邻故障','Astra Low','Astra High','Neon Low','Neon High','稳定检出份数'],d.nearby.map(v=>[v.name,...v.totals.map(n=>n+'/3'),v.caught+'/12']))}

144 项相邻回退判定中，101 项稳定检出，41 项未触发，1 项触发后测试仍通过，1 项待复核。每项都包含三次独立运行，未触发的分支没有被试到。[逐项触发计数与断言](neighbors.csv)

${review.details.join('\n\n')}

${issues.length?table(['提交','回退','判定','三次触发计数','三次结果'],issues.map(v=>[sample(d.rows.find(r=>r.id===v.id)),v.name,probeLabels[v.state],v.hits.map(x=>x??'未知').join(' / '),v.results.join(' / ')])):'所有移植判定均具备重复的失败位置，见下方每份提交对应的检出证据。'}

## 升档带来什么

${st.outcomes.map(s=>'- '+s).join('\n')}

${table(['模型','Low 输出量中位数','High 输出量中位数','用时倍数','输出量倍数','交付变化（份）','稳定检出变化（项）'],d.pairs.map(p=>[p.name,thousands(p.low.output),thousands(p.high.output),fmtRatio(p.seconds),fmtRatio(p.output),p.diff,p.testDiff]))}

开发用时含工具等待和自测。每种客户端最多同时开发三份，共享机器会影响计时。比较只在同一客户端、同一系列内用两档中位数计算比值。输出量直接读取各自的 output_tokens，不折成账单。${t.observed} 份回传具体型号，其余按请求记录。

## 逐份开发结果

${table(['提交','普通通过轮次','主交付','竞态版','回退检出','开发秒','实现增 / 删','新增测试行','输出量'],d.rows.map(r=>[sample(r),(r.wins??'—')+'/3',yes(r.primary),r.race,(r.caught??'—')+'/6',dec(r.seconds),r.added+' / '+r.deleted,r.tests,thousands(r.output)]))}

## 旧题复测单独看

复用 [v1.4.0 全部 24 份提交](../repair-140/README.md)。旧成绩不变。基于原结果增加验收场景，属于事后补充。没有新的开发用时或新增测试分数。扩展验收开始前，两个正确实现均通过，原始工程和八种单项回退均有连续三轮不符。

${table(['工单','旧版交付与竞态','扩展普通','扩展竞态版','两项都过','普通观测量'],d.x.tasks.map(r=>[r.name,r.old+'/12',r.primary+'/12',r.race+'/12',r.ready+'/12',thousands(r.nobs)+(r.task==='folio'?' 次读取响应':' 个状态检查点')]))}

- **旧链接再现**覆盖 300 件作品、256 版历史和 32 个同时启动的读取方，复核撤回后再发布、成员进出、缓存、分页和导出。
- **订阅切换**保留 15 代正在收尾的旧会话，继续注册第 16 代。另外分别核对 2,000 次投递和 64 个发送方与停止、退出的并发结果。

[完整扩展规则](../../lab/extension.md)　[24 份原始摘要与复测](extension.csv)　[冻结记录](../../${root}/extension-plan.json)

## 这组证据能说明什么

${review.scope}

- [起始工程](../../lab/desk)共 ${d.project.lines} 行 Go，非测试代码 ${d.project.sourceLines} 行。其中 ${d.project.editableFiles} 个文件的 ${d.project.editable} 行实现可改。手写对照修改的 ${d.project.referenceFiles} 个既有文件共 ${d.project.reference} 行，另有观测计数代码。文件总长不能直接代表定位难度。
- 一份作答在三轮普通验收中各有 823 个检查点、1,133 个观测。并发组的一处检查点可包含多个响应。另跑一次竞态版。${t.alarms} 份报告了数据竞争。没有报告也不能排除其他调度下的问题。
- 新工单使用 ${d.totals.deskControls} 个容器做校准，${d.totals.pilot} 个做正式验收。旧题分别 ${d.totals.extensionControls} 个和 ${d.totals.extension} 个。补充诊断分别 ${d.totals.followupControls} 个和 ${d.totals.followup} 个。合计 ${d.totals.containers} 次独立容器运行。每份完整新提交包含一次自测、三轮普通、一次竞态和 21 次初次移植。追加 4 次格式验收和 57 次移植。计数按整套测试记录，定位到同一断言是支持性证据，不能单凭行号证明因果。
- 暂未引入真实数据库、多实例、跨进程恢复或额外模型。${review.next}

## 文件与核对

${Object.entries(glossary).map(([k,v])=>'['+v+']('+k+'.csv)').join('　')}

[新工单输入](../../${root}/inputs.json)　[试跑记录](../../${root}/pilot.json)　[全量索引](../../${root}/index.json)　[原始文件摘要](../../${root}/evidence.sha256)　[仓库文件摘要](sha256.txt)

\u0060\u0060\u0060sh
bash lab/local.sh check
bash lab/local.sh inspect example page
bash lab/local.sh inspect astra63-low-desk-1
bash lab/local.sh inspect y-astra63-low-desk-1 modern-004 1
# 发布页完整 ZIP 解压后，在其根目录运行
bash lab/local.sh full
\u0060\u0060\u0060

## 每份提交的实现、测试和证据

${d.rows.map(r=>`<a id="${r.id}"></a>

### ${r.label} · 第 ${r.n} 次

[\u0060${r.id}\u0060](../../${root}/submissions/${r.id}/attempt.json)　·　${r.cli}　·　${r.observed.join('、')||'仅按请求记录型号'}　·　${dec(r.seconds)} 秒

主交付${yes(r.primary)}，竞态版${r.race}，静态检查${yes(r.vet)}。${r.problem?'首个问题为 '+r.problem+'。':''}新增通过测试 ${r.addedTests.length} 个。${r.diagnoses.length?'正常移植对照三次结果为 '+r.controls.join('、')+'。':''}

${r.files.map(f=>'['+f.path+'](../../'+root+'/submissions/'+r.id+'/files/'+f.path+'.txt)').join(' · ')}

${r.diagnoses.length?table(['变更','判定','触发数','断言位置'],r.diagnoses.map(v=>[v.name,probeLabels[v.state],v.hits.map(x=>x??'未知').join(' / '),v.line?reference(r.id,v.line):'—'])):'此份无移植结果。'}

追加格式复核　旧端${yes(r.cursors[0].ok)}，新端${yes(r.cursors[1].ok)}。相邻回退检出 ${r.nearCount}/12。[查看整组原始判定](../../${root}/followup.json)

[返回总表](#逐份开发结果)`).join('\n\n')}
`
}
