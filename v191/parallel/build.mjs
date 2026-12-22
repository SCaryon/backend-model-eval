import fs from 'node:fs'
import {join}from'node:path'
import assert from 'node:assert/strict'
import {main,sha}from '../runner/lib.mjs'
import {dataset,distribution}from './data.mjs'
import {csv,seconds,verdict,label}from '../report/data.mjs'
import {page}from '../report/page.mjs'

const table=(headers,rows)=>[headers,headers.map(()=>'---'),...rows].map(r=>'| '+r.join(' | ')+' |').join('\n')
export function files(d){
 const names=d.tasks.map(k=>d.labels[k]||k)
 const first=d.profiles.filter(q=>q.missing===0)
 const rank=first.length?Math.max(...first.map(q=>q.passed)):null
 const best=first.filter(p=>p.passed===rank)
 const summary=first.length?first.length+' 个档位有完整记录。其中最高为 '+rank+'/'+d.tasks.length+'，达到这一结果的有 '+best.map(q=>q.label).join('、')+'。':'没有档位收齐全部可判断的结果。'
 const identifier=task=>d.labels[task]||task
 const a=[
 '# Gemini 后端工单试点 · v'+d.version,
 '**'+d.all+' 份独立开发中，代码验收通过 '+d.passed+' 份，需返工 '+(d.all-d.passed-d.missing)+' 份，缺失 '+d.missing+' 份。** '+summary,
 '[交互报告](index.html) · [逐份代码结果](trials.csv) · [同题配对](pairs.csv) · [汇总](summary.json)',
 '本表按系列与档位列示，非综合能力排名。每档每题一次，同一工单的重复验收只检查一致性。缺失不算输赢。目录中额外的 Go 构建缓存、测试程序与日志单独统计，不影响正确实现的代码验收。越界改动仍会被拦截。',
 table(['系列 / 档位','通过 / 有效',...names,'有残留的有效份数','移植检出 / 可判断','3 / 6 / 9 路中位秒'],d.profiles.map(p=>[p.label,p.passed+'/'+p.count,...p.cells.map(x=>verdict(x.delivered)),p.residue,p.reproduced+'/'+p.transplanted,p.stageText])),
 '## 开发并发与计时',
 '开发并发从 3 路增至 6 路，稳定后增至 9 路。原 90 个位置、客户端与代码验收均保留。按每份开发的起止时间划分，跨阶段的单列。阶段表示同时运行上限，实际同时运行数在队列收尾时会减少。不同并发阶段和不同工单的用时不能直接用来判断档位速度。',
 table(['并发阶段','开发数','可判断','等待中位秒'],d.phases.map(stage=>{const group=d.rows.filter(r=>r.phase===stage),v=distribution(group);return [stage,group.length,v.n,seconds(v.median)]})),
 '[分阶段逐档用时](timings.csv) · [同题同并发的用时差](timing-pairs.csv)',
 '## 升档多解决了什么',
 '逐一展示同系列的档位组合，净变化按右侧减左侧。仅双方均有有效尝试的工单参加比较。表中只比较交付。用时差另按同题且同并发阶段计算。',
 table(['左 → 右','配对','左侧独过','右侧独过','净增'],d.pairs.filter(p=>p.a.split(' ')[0]===p.b.split(' ')[0]).map(p=>[p.a+' → '+p.b,p.n,p.loss.map(identifier).join('、')||'无',p.gain.map(identifier).join('、')||'无',p.delta??'—'])),
 '## 失败和未判定的原因',
 d.rows.every(x=>x.delivered)?'没有失败或缺失。':table(['档位','工单','结果','证据摘要'],d.rows.filter(x=>!x.delivered).map(x=>[label(x),identifier(x.task),verdict(x.delivered),x.detail+' '+x.errors.join(' / ')])),
 '## 适用范围',
 '五个公开项目的包级历史代码，使用本地合成数据。两道预约题来自同一项目。模型有可能见过公开解法。每格仅一次，没有维护者合并评审、人工工时或账单数据。不能推出总体代际增幅或稳定的任务复杂度上限。',
 '完整验收包含既有回归、独立业务断言、每个目标包的新增测试和竞态检查。每条验收路径包含三轮普通测试、一次竞态测试。新增测试移植到旧版仅作独立诊断。旧版与测试编译不兼容不改变交付分数。',
 '开发工具为 agy '+d.cli+'，'+d.verified+'/'+d.all+' 份客户端回传型号与请求一致。每次最长 45 分钟，先三路，后六路，最后九路。运行时间包含本地工具、自测和等待。用量来自 CLI 最终记录，未回传字段留空，不将 token 换算为金额。共同任务的判据在开跑前冻结。',
 '配置摘要 `'+d.config+'`　匿名原判摘要 `'+d.ledger+'`'
 ].join('\n\n')+'\n'
 const trials=csv([['阶段','系列','档位','请求','回传','身份','工单','代码结果','原因','状态','目录规范','构建残留','移植结果','稳定自测数','秒','输入','输出','思考','缓存读取','匿名编号','证据摘要'],...d.rows.map(x=>[x.phase,x.family,x.effort,x.model,x.observed,x.identity,x.task,verdict(x.delivered),x.detail,x.status,x.clean?'干净':'有额外文件或违规',JSON.stringify(x.artifacts),x.regression,x.newTests,x.seconds,x.input,x.output,x.thinking,x.cache,x.anonymous,x.digest])])
 const pairs=csv([['左侧','右侧','同题数','都过','仅右侧通过','仅左侧通过','都返工','缺失','净增','右侧独过工单','左侧独过工单'],...d.pairs.map(p=>[p.a,p.b,p.n,p.both.length,p.gain.length,p.loss.length,p.neither.length,p.missing.length,p.delta,p.gain.join(' '),p.loss.join(' ')])])
 const times=csv([['档位','并发阶段','可判断','中位秒'],...d.profiles.flatMap(p=>d.phases.map(k=>[p.label,k,p.waits[k].n,p.waits[k].median]))])
 const timepairs=csv([['左','右','阶段','同题有效配对','右减左中位秒'],...d.pairs.flatMap(p=>d.groups.map(k=>[p.a,p.b,k,p.waitByStage[k].n,p.waitByStage[k].seconds]))])
 const html=page(d).replace("fmt(p.fast)","p.stageText").replace("中位用时","中位秒 3 / 6 / 9 路").replace("开发用时 '+fmt(x.seconds)","开发阶段 '+x.phase+' 路，用时 '+fmt(x.seconds)").replace('五个开源项目的包级摘录','等待按 3、6、9 路上限分别显示。跨阶段用时单列在 CSV。五个开源项目的包级摘录').replace('配对明细</a>','配对明细</a><a href="timings.csv">分阶段用时</a>')
 const bundle={'README.md':a,'index.html':html,'timings.csv':times,'timing-pairs.csv':timepairs,'trials.csv':trials,'pairs.csv':pairs,'summary.json':JSON.stringify(d,null,2)+'\n'}
 bundle['sha256.txt']=Object.entries(bundle).map(([k,v])=>sha(v)+'  '+k+'\n').join('')
 return bundle
}
if(main(import.meta)){
 const [root,dir,mode]=process.argv.slice(2)
 assert(['build','verify'].includes(mode))
 const d=dataset(root)
 if(mode==='build')fs.mkdirSync(dir,{recursive:true})
 for(const [file,text]of Object.entries(files(d))){
  if(mode==='build')fs.writeFileSync(join(dir,file),text,{flag:'wx'})
  else assert.equal(sha(fs.readFileSync(join(dir,file))),sha(text),file)
 }
 console.log(mode,d.all,d.passed,d.missing,d.verified)
}
