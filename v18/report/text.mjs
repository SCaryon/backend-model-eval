import {labels} from './data.mjs'
export const sec=s=>s==null?'—':Math.round(s)+' 秒'
export const fraction=(n,d)=>d?n+'/'+d:'—'
export const signed=n=>n==null?'—':n>0?'+'+n:String(n)
export const fixed=(n,k=1)=>Number.isFinite(n)?n.toFixed(k):'—'
export const status=x=>x==null?'未运行':x?'通过':'未过'
export const origin=id=>({'ref-perf-clean':'手写优化 A','ref-perf-alt':'手写优化 B','ref-perf-starter':'起始工程'})[id]
const body=(headers,rows)=>[headers,headers.map(()=> '---'),...rows].map(row=>'| '+row.map(x=>String(x).replaceAll('|','\\|').replaceAll('\n',' ')).join(' | ')+' |').join('\n')
export function takeaway(s){
 const t=s.total
 const delta=s.pairs.map(p=>p.effort+' '+signed(p.delivery)+' 份').join('，')
 const measured=s.task==='perf'?'功能通过 '+fraction(t.functional,t.n)+'，负载单轮达标 '+fraction(t.load.wins,t.load.rounds)+'。':''
 const action={
 ceiling:'按预定门槛偏易，保留回归用例。',
 floor:'按预定门槛偏难，先检查失败是否集中在同一约束。',
 promising:'两份以上独立提交在同一新规则上稳定失败，值得为这一题型另拟正式工单。',
 inconclusive:'没有足够重复的失败证据，暂不扩大开发量。',
 incomplete:'有调用异常，缺失结果不能当成业务失败。'
 }[s.decision.decision]
 return measured+'同档交付差为 '+delta+'。'+action
}
export function verdict(d){
 const [f,p]=d.sections
 return '分片交接完成 '+f.total.delivered+'/12，'+f.verdict+'。大展导出完成 '+p.total.delivered+'/12，'+p.verdict+'。'
}
export const brief=d=>d.total.missingModel?'CLI 有 '+d.total.missingModel+' 次未回传实际型号，按请求档位分组，无法独立确认服务端版本。':'所有调用都记录了对应的 CLI 型号。'
export function breakdown(s){
 const t=s.total
 return body(['Astra 请求档位','功能通过','完整交付','测试有效','四项全检出','检出项数','开发中位用时'],
  s.groups.map(p=>[p.label,fraction(p.functional,p.n),fraction(p.delivered,p.n),fraction(p.valid,p.n),fraction(p.complete,p.valid),fraction(p.hits,p.possible),sec(p.dev)]))+
  '\n\n'+body(['需要保护的行为','检出','触发仍通过','未触发','待复核'],s.probes.map(p=>[p.name,fraction(p.caught,p.n),p.missed,p.untouched,p.review]))+
  '\n\n三轮都没有破坏旧功能的有 '+t.guard+'/'+t.n+' 份，竞态版通过 '+t.race+'/'+t.n+' 份。本题每轮 '+s.meta.checks+' 个检查点，823 个属于原功能。'
}
export function failureNotes(s){
 const bad=s.groups.flatMap(p=>p.trials).filter(r=>!r.ready)
 if(!bad.length)return '本题未观察到交付失败。'
 return bad.map(r=>'- '+r.label+' 第 '+r.n+' 份。'+r.reason+'。'+(r.issues[0]?.mismatch[0]??'')).join('\n')
}
export function metrics(d){
 return body(['请求档位','五轮负载达标合计','RSS MiB','P99 毫秒','页/秒'],
  d.sections[1].groups.map(g=>[g.label,fraction(g.load.wins,g.load.rounds),fixed(g.typical.rss),fixed(g.typical.p99,2),fixed(g.typical.speed,0)]))
}
export function loadGrid(d){
 return body(['档位或对照','五轮达标','完整测量轮数','内存耗尽','超时','RSS MiB','P99 毫秒','页/秒'],
  [...d.baselines.map(b=>({label:origin(b.id),load:b.load})),...d.sections[1].groups.flatMap(p=>p.trials.map(r=>({label:r.label+' #'+r.n,load:r.load})))].map(({label,load:l})=>[
  label,fraction(l.wins,l.rounds),l.measured,l.oom,l.timeout,fixed(l.rss),fixed(l.p99,2),fixed(l.speed,0)]))
}
export function markdown(d,note){
 const [f,p]=d.sections
 const byPair=body(['工单','推理档','功能差','完整交付差','全检出份数差','检出项数差','开发用时比'],
  d.sections.flatMap(s=>s.pairs.map(x=>[s.ticket,x.effort,signed(x.functional),signed(x.delivery),signed(x.all),signed(x.hits),fixed(x.devRatio,2)+' 倍'])))
 const rows=body(['工单','档位','序号','功能','交付','四项检出','开发用时','证据'],
  d.sections.flatMap(s=>s.groups.flatMap(p=>p.trials.map(r=>[s.ticket,r.label,r.n,status(r.functional),status(r.ready),r.quality?r.detected+'/4':'不计',sec(r.seconds),
   '['+r.id.slice(-6)+'](../../runs/bench-180/submissions/'+r.job+'/attempt.json)']))))
 return `# v1.8.0 · 分片交接与大展导出

**${note}**

按事先冻结的完整交付标准，两题均偏易。本轮保留作回归用例，未扩至更多档位。

[交互报告](index.html) · [校准协议](../../v18/protocol.md) · [逐份结果](trials.csv) · [每轮负载](load.csv) · [测试检出](tests.csv)

两题使用本地合成的展览数据，真实调用 Codex CLI。每题每档独立开发三次。${brief(d)}每题单独评估难度，不能据此对模型综合能力排序。

## 同一推理档下，新版多交付几份

${byPair}

份数差和检出项数差按 GPT-6.3 减 GPT-6.2 计算。开发用时比为新版除以旧版的中位用时。双方三份测试都能评分才给出检出差。开发最多三路同时进行，耗时受本机和服务负载影响。

## F-803 · 一条记录抄坏后，下一台终端还能继续吗

${takeaway(f)}

接收机在任意字节处分块，必须保留两代记录的原始续页文本。遇到损坏的片段，应交付准确错误和字节位置，仍然接收后续正常记录。读到最后的字节时，处理数据、读取错误和回调停止的先后顺序也要正确。[题面](../../v18/tasks/stream/TASK.md) · [协议](../../v18/tasks/stream/docs/tape.md)

${breakdown(f)}

${failureNotes(f)}

12 份提交的实现改动都集中在 internal/feed/cursor.go 和 internal/stream/tape.go。已有程序提供了两代游标的解析与校验逻辑。结果只反映在这个现成工程里补完分片交接的能力。

## P-801 · 32 台终端同时导出，能否按期交班

${takeaway(p)}

从 8 万件作品中先发出第一页的 53 件，再写入 2 万条变更。32 路读取涵盖旧版续页、新版全量、增量和筛选。结果逐路比对页数、条数和完整内容与顺序的 SHA-256 摘要。正常业务与竞态通过后，仍须达到大规模交付约定。[题面](../../v18/tasks/perf/TASK.md) · [工作负载](../../v18/tasks/perf/docs/export.md)

${breakdown(p)}

${failureNotes(p)}

### 为什么交付相同，测试覆盖却有差异

12 套测试只有 2 套稳定检出全部四项。不同选区串页最容易漏掉，9 套没有走到这一分支，1 套触发后仍通过，仅 2 套稳定检出。实际业务中，同一批作品按相册和标签分别导出，如果错误地复用上一份清单，就可能把其他展区的作品送到当前终端。

两套测试对旧版本续页的检出不稳定。[6.2 High 第 1 份](../../runs/bench-180/submissions/astra62-high-perf-1/files/shift_test.go.txt#L123) 三轮触发 0、1、2 次，[6.2 Medium 第 2 份](../../runs/bench-180/submissions/astra62-medium-perf-2/files/export_test.go.txt#L215) 触发 1、1、0 次。两者都让更新和读者并发启动，没有确保在续页前发生更新。每套有一轮未触发，按原规则都不计稳定检出。这里评的是新增测试识别预设错误的能力，不能据此断定提交本身会串页。

### 性能差异

${metrics(d)}

每份实现先取五轮中位数，每档再取三份独立实现的中位数。[分档指标](metrics.csv)与[原始测量](load.csv)均可复核。新旧同档吞吐量在 Medium 从 7,266 增至 8,626 页/秒，High 从 9,531 降至 8,843 页/秒。没有观察到一致方向。不同种子和并发时序下的 P99 波动较大，同一份 6.2 High 第 1 次提交的五轮范围为 1.276 至 252.729 毫秒。

60 轮都返回了正确内容。57 轮同时满足三项要求，另 3 轮分别属于 6.2 Medium 第 3 份、6.2 High 第 1 份、6.3 Medium 第 1 份，均超出延迟上限，其中后两份还低于吞吐要求。每份最多有一轮未达标，符合至少四轮达标的原约定。

### 五轮完整负载

${loadGrid(d)}

每轮使用一个新容器，1 CPU，96 MiB，14 秒。三项同时达标要求峰值 RSS 不超过 92 MiB，P99 不超过 250 毫秒，平均吞吐至少 3,000 页/秒。须至少 4/5 轮达标，任何清单错误或非资源性异常退出均不能通过。P99 包含冷读与并发等待，读取吞吐含内容核验。表中后三列为各份可完整测量轮次的中位数，超时、内存耗尽和错误结果不补零。测量覆盖不同的行不宜直接比较。

初始 100 毫秒阈值下，手写版有一轮约 141 毫秒。发题前调整并重跑五轮，原版 0/5，两种手写优化均为 5/5。机器的其他后台工作仍可能影响数据。[预测](../../runs/bench-180/preflight.json) · [五轮对照](baselines.csv)

## 开发记录

${rows}

## 复核

- ${d.cli}，每份 45 分钟上限。${d.total.submitted}/24 份合规提交。开发结束后按匿名编号串行验收，先写难度判断再关联档位。${d.controls} 组手写对照共 ${d.controlBoxes} 次隔离运行，候选共 ${d.boxes} 次。手写对照不计入模型成绩。
- 每套新增测试在正常副本和四种回退副本各跑三轮。正常副本有效、实际触发且三轮在同一行断言失败才计检出。无效对照不进入检出率分母。测试检出独立于完整交付。
- 两道旧题继续保留。此次两道新题均为校准，未加入正式排名。使用 Node 23 运行 **bash v18/local.sh check**，完整证据包可用 **bash v18/local.sh full** 从原始记录复算。两者均不触发模型调用。

[分档汇总](summary.csv) · [新旧差分](pairs.csv) · [三轮稳定首错](failures.csv) · [冻结输入](../../runs/bench-180/inputs.json) · [手写对照](../../runs/bench-180/controls.json) · [匿名判定](../../runs/bench-180/blind.json) · [对应档位](../../runs/bench-180/key.json)
`
}
