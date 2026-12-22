import fs from 'node:fs'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {ids,report,catalog} from '../catalog.mjs'
import {dataset,tables} from './data.mjs'
import {audit} from './audit.mjs'
import {title,mark,label,backLabel,fmt,delta} from './score.mjs'
import {page} from './page.mjs'

const pipe=r=>'| '+r.join(' | ')+' |'
const table=(header,rows)=>[pipe(header),pipe(header.map(()=>'---')),...rows.map(pipe)].join('\n')
const unique=(p,kind,who)=>who+'独自通过的工单为 '+p.buckets[kind].map(t=>catalog[t][0]).join('、')
function compare(rows){
 return table(['比较（前 → 后）','配对','前过 → 后过','净增','都过','仅后过','仅前过','都需返工','缺失'],
 rows.map(({name,n,a,b,delta:v,buckets:k})=>[name,n,a+' → '+b,delta(v),k.both.length,k.gain.length,k.lost.length,k.neither.length,k.missing.length]))
}
function summary(d){
 const all=d.records,diag=all.filter(x=>x.diagnostic),pass=all.filter(x=>x.delivered).length,missing=all.filter(x=>x.delivered===null).length
 const [h,m]=d.pairs,[ah,am]=d.diagnosticPairs
 const status=p=>p.n?p.a+'/'+p.n+' → '+p.b+'/'+p.n:'无可配对结果'
 const place=(r)=>r.diagnostic?mark(r.delivered)+'¹':mark(r.delivered)
 const labels=ids.map(label)
 const nUnknown=all.filter(x=>x.observed==='未回传').length
 const t1=Math.min(...all.map(x=>Date.parse(x.started))),t2=Math.max(...all.map(x=>Date.parse(x.ended)))
 const totalChecks=all.reduce((s,x)=>s+x.rounds,0)
 const context=diag.length?'去除可识别的构建产物后，High 为 '+status(ah)+'，Medium 为 '+status(am)+'。':'没有需要剔除构建产物另验的样本。'
 const parts=[
 '# 同样六张 Go 工单，换代后能多交付几张？',
 '**按原定交付规则，GPT-6.2 Astra 到 GPT-6.3 Astra 的 High 为 '+status(h)+'，Medium 为 '+status(m)+'。** '+context,
 '本次是 5 个开源项目的 6 张合并历史工单回放，24 次独立开发，每个配置每题只做一次。'+pass+' 份通过，'+(all.length-pass-missing)+' 份需返工，'+missing+' 份缺失。样本只能说明这批具体约束下做成过什么，不能估算整代模型普遍提升了多少。',
 '[观众版](index.html) · [开发者复核](review.md) · [agy 评审](agy-review.md) · [逐条核对](assessment.md) · [执行协议](../../v19/protocol.md) · [原始方案](../../v19/v1.9-后端模型换代评测方案.md) · [逐次记录](trials.csv) · [配对表](pairs.csv) · [每次验收](runs.csv) · [复算](../../v19/report/README.md)',
 '## 谁独立交付了哪张工单',
 table(['工单',...labels],d.tasks.map(t=>['['+title(t.task)+'](../../v19/briefs/'+t.task+'.md)',...ids.map(id=>place(all.find(x=>x.profile===id&&x.task===t.task)))])),
 '¹ 标记原始目录中存在 Go 构建或测试产物、已按相同规则另验的提交。未标记的结果保持不变。只有新旧双方都有有效尝试才计算净增。',
 '## 按发题前冻结的规则配对',
 compare(d.pairs),
 '主比较为 High 换代。'+[h,m].map((p,i)=>(i?'Medium 档':'High 档')+'有 '+p.buckets.gain.length+' 张仅新版通过、'+p.buckets.lost.length+' 张仅前代通过。'+(p.buckets.gain.length?unique(p,'gain','新版')+'。':'')+(p.buckets.lost.length?unique(p,'lost','前代')+'。':'')).join(''),
 '## 只去除构建产物后，判断会变吗？',
 '这是见到首批目录残留后增加的复核。主判保留原样。检查全部工作区，只有起始文件完整、有效源码改动符合范围、额外文件均为可识别的 Go 缓存、测试二进制或测试日志才进入另验。没有编辑模型代码或提示模型重做。'+diag.length+' 份符合条件，'+diag.filter(x=>x.diagnostic.delivered).length+' 份另验通过。无法复查原目录的有 '+all.filter(x=>x.omittedChecks).length+' 份。',
 compare(d.diagnosticPairs),
 ...(diag.length?[table(['工单','请求档位','额外文件','原判','另验','代码验收'],diag.map(x=>[catalog[x.task][0],label(x.profile),x.extra,mark(x.delivered),mark(x.diagnostic.delivered),x.diagnostic.delivered?'自测和独立验收通过':x.diagnostic.why]))]:[]),
 '## 难度和代价',
 table(['请求档位','原判','L3 候选','L4 候选','移植检出 / 可判断','等待中位秒','开发合计秒','输入 token','输出 token','其中推理输出'],d.summary.map(x=>[label(x.profile),x.all,x.l3,x.l4,x.reproduced+'/'+x.comparable,fmt(x.seconds,1),fmt(x.total,1),fmt(x.input),fmt(x.output),fmt(x.reasoning)])),
 'L3 侧重重复、乱序或恢复，L4 还带资源上限或演进约束。各级仅 3 张，未测 L1、L2，没有双人独立分级或人类无 AI 工时。单次成功不能推出稳定等级。把新增测试移植回旧版，仅出现新增测试失败才计检出。旧版不可编译或归因不清不进入检出分母，也不改变主判。',
 '时间从启动 CLI 到退出，含失败、编译、自测和等待，最多 3 个开发会话同时运行。整批开发历时 '+fmt((t2-t1)/60000,1)+' 分钟。输入含缓存，推理输出为输出的一部分。没有可核对的现金成本、维护者验收或返工分钟。各请求档位使用 '+d.cli+'，其中 '+nUnknown+' 份没有实际型号回传。按请求档位列示，无法独立确认未回传的服务端路由。',
 '## 逐题复核',
 '以下举例描述初始版本的缺陷。模型失败原因另列。点击匿名编号可下载独立验收记录，点击档位可查看提交。'
 ]
 for(const t of d.tasks){
  const rows=all.filter(x=>x.task===t.task)
  parts.push('### '+t.code+' · '+t.question,
    t.example+' '+t.limit+' [原始合并记录]('+t.link+') · [验收代码](../../v19/observe/'+t.task+'.go.txt)',
    table(['档位','开发秒','匿名证据','含新增测试','独立验收','测试移植','原判说明'],rows.map(x=>[
      '['+label(x.profile)+'](../../runs/field-190/submissions/'+x.job+'/)',fmt(x.seconds,1),
      '['+x.id+'](../../runs/field-190/evidence/'+x.id+'.json.gz)',x.self||'未执行',x.exam||'未执行',backLabel[x.backtest],x.why
    ])))
 }
 parts.push('## 如何复核',
  '先读 [发题配置](../../runs/field-190/inputs.json) 和 [六题校准](../../runs/field-190/controls/)，再看 [匿名原判](../../runs/field-190/anonymous.json)。原判执行 '+totalChecks+' 次容器内测试，含移植观察。所有测试均使用合成数据。开发与验收分离，重复验收不增加独立开发样本数。证据仅包含脱敏事件、代码和运行输出，不含模型完整对话。')
 return parts.join('\n\n')+'\n'
}
const mode=process.argv[2]||'verify'
assert(['build','verify'].includes(mode))
console.log(audit())
const d=dataset()
const files={...tables(d),'README.md':summary(d),'summary.json':JSON.stringify(d,null,2)+'\n','index.html':page(d)}
fs.mkdirSync(report,{recursive:true})
for(const [k,body] of Object.entries(files)){
 const dest=join(report,k)
 if(mode==='build')fs.writeFileSync(dest,body)
 else assert(fs.readFileSync(dest,'utf8')===body,'report differs '+k)
}
if(mode==='verify')for(const k of ['review.md','agy-review.md','assessment.md'])assert(fs.statSync(join(report,k)).size>0,k)
console.log(mode,'verified',Object.keys(files).length,'files')
