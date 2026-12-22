import {read,hash} from '../../field/lib.mjs'
import {root,tasks,ids,catalog,pins} from '../catalog.mjs'
import {validate,configFile} from '../runner/plan.mjs'
import {verify,evidence,frozen} from '../runner/judge.mjs'
import {diagnostics,detail} from './artifacts.mjs'
import {label,compare,totals,mark,backLabel} from './score.mjs'

const issueName={
 scope:'目录或交付范围违规',missing:'缺少原文件',timeout:'开发超时',
 'exam-compile':'独立验收编译失败','self-compile':'带新增测试构建失败',
 'history-incomplete':'既有用例未全部通过','no-running-test':'未发现稳定运行的新增测试',
 'exam-failed':'独立验收未通过','self-failed':'带新增测试验收未通过',race:'数据竞态',resource:'超出运行资源',
 'protected-file':'限定目录以外有改动','oversize':'出现大于 1 MiB 的文件',
 'no-new-test':'未新增测试文件','no-implementation':'未交实现','too-many-files':'文件过多',
 'invalid-tree':'文件目录无效','unsupported-build':'违反测试或构建要求'
}
const kindName={'go-cache':'Go 缓存','go-test-log':'Go 测试日志','go-test-binary':'Go 测试二进制',other:'其他文件'}
export const facts={
 im3:['在另一台设备已读后，红点还剩多少？','读到第 103 条，当前最大序号为 106。旧版错误清零，正确结果是还有 3 条未读。','客户端已读同步与本地库替身。没有运行完整消息服务。'],
 im4:['房间突然涌入消息，历史会丢吗？','第 56 条慢速消息到达时，旧版保留 56 条，目标是保留 32 条，只有高峰才扩容。','只观察历史容量、顺序、时间窗和并发访问，未测长期内存峰值。'],
 ord3:['别人已经开充，预约还占着位置吗？','另一张卡开充后，旧预约仍在。到期时才发出过期事件，实际应当场按失败结束。','在核心包检查快照、事件、持久状态和恢复，没有接真实充电桩。'],
 ord4:['桩离线后补报，合作方还能收到正确会话吗？','旧预约到期后才收到开充记录，旧版没有把原合作方和授权引用带到新会话。','只测补报关联与 50 条保留边界，未连接真实合作方。与上一张共用项目。'],
 exp3:['同名记录翻到下一页，会重复吗？','第 5 条重复出现了前面的记录。新请求更换页大小或重试后，仍应逐行读完。','固定顺序的内存预览，覆盖两套 API。未模拟写入同时发生。'],
 exp4:['大通讯录能边读边导出吗？','旧版一次索取全本。要求每页最多 100 条，读完前已有压缩数据写出，部分失败仍保留完整页。','使用内存端口和合成联系人，未测真实多租户流量和任意数据量的内存上界。']
}
function track(run){
 if(!run)return null
 if(run.image.error)return '编译失败'
 return run.results.every(r=>r.code===0&&!r.oom&&!r.timeout)?'通过':'失败'
}
export function explain(v,m,files){
 if(v.status==='scope')return [...m.problems.map(k=>issueName[k]||k),files].filter(Boolean).join('，')
 if(v.status==='missing')return m.reroutes.length?'发生改派':m.failures.join('/')||m.stderrCategory||'型号或工具异常'
 if(v.delivered)return '全部门槛通过'
 return v.issues.map(k=>issueName[k]||k).join('，')
}
export function dataset(){
 const cfg=validate(),list=diagnostics(verify(cfg),cfg)
 const records=list.map(({job,m,v,residue,diagnostic,events})=>{
  const x=read(evidence(v.id))
  const extra=Object.entries(residue.kind).map(([k,n])=>n+' 个 '+kindName[k]).join('，')
  const aux=diagnostic?read(detail(v.id)):null
  return {task:job.task,profile:job.profile,id:v.id,job:job.id,model:job.model,observed:m.observed.join('/')||'未回传',
    cli:m.cli,started:m.startedAt,ended:m.finishedAt,seconds:m.elapsedMS/1000,input:m.usage?.input_tokens??null,
    cached:m.usage?.cached_input_tokens??null,output:m.usage?.output_tokens??null,reasoning:m.usage?.reasoning_output_tokens??null,
    status:v.status,delivered:v.delivered,issues:v.issues,files:m.changed,extra,problem:m.problems,
    why:explain(v,m,extra),backtest:v.regression,added:v.newTests.length,exam:track(x.exam),self:track(x.self),
    omittedChecks:!!residue.unavailable,diagnostic:diagnostic?{delivered:diagnostic.delivered,why:explain(diagnostic,m,''),backtest:diagnostic.regression,exam:track(aux.exam),self:track(aux.self),added:diagnostic.newTests.length}:null,
    digest:v.digest,rounds:[x.exam,x.self,x.backtest].reduce((a,b)=>a+(b?.results.length||0),0),
    goTest:events.some(e=>e.goTest)}
 }).sort((a,b)=>tasks.indexOf(a.task)-tasks.indexOf(b.task)||ids.indexOf(a.profile)-ids.indexOf(b.profile))
 const compact=rows=>compare(rows).map(({pairs,...rest})=>rest)
 const alt=records.map(r=>r.diagnostic?{...r,...r.diagnostic}:r)
 return {version:cfg.version,prepared:cfg.preparedAt,graded:read(frozen).frozenAt,
  configHash:hash(configFile),ledgerHash:hash(frozen),cli:cfg.cli.codex.version,
  records,summary:totals(records),pairs:compact(records),diagnosticPairs:compact(alt),diagnosticSummary:totals(alt),
  tasks:tasks.map(t=>({task:t,code:catalog[t][0],title:catalog[t][1],link:pins[t].url,project:pins[t].repo,pr:pins[t].id,
   question:facts[t][0],example:facts[t][1],limit:facts[t][2]})),profiles:Object.fromEntries(ids.map(k=>[k,label(k)]))}
}
export function csv(rows){
 return '\uFEFF'+rows.map(row=>row.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n'
}
export function buildErrorRow(r,source,channel){
 return [catalog[r.task][0],label(r.profile),r.id,source+' '+channel,'构建失败',null,null,null,null,null,null,null,null]
}
export function tables(d){
 const per=[['工单','请求档位','匿名号','提交目录','请求型号','回传型号','CLI','开始 UTC','结束 UTC','开发秒','输入 token','缓存输入','输出 token','推理输出','状态','交付','详情','含自测','独立验收','通过的新测试数','新增测试移植到旧版','附加文件','另验交付','另验说明','另验移植','文件','容器次数含移植','证据 SHA256']]
 const checks=[['工单','档位','匿名号','路径','包','轮次','竞态','退出码','超时','内存溢出','容器运行毫秒','失败用例','镜像']]
 for(const r of d.records){
  const diag=r.diagnostic
  per.push([catalog[r.task][0],label(r.profile),r.id,r.job,r.model,r.observed,r.cli,r.started,r.ended,r.seconds,r.input,r.cached,r.output,r.reasoning,r.status,mark(r.delivered),r.why,r.self,r.exam,r.self?r.added:null,backLabel[r.backtest],r.extra,diag&&mark(diag.delivered),diag?.why,diag&&backLabel[diag.backtest],r.files.join(' / '),r.rounds,r.digest])
  for(const [source,p] of [['主判',evidence(r.id)],...(diag?[['另验',detail(r.id)]]:[])]){
   const x=read(p)
   for(const channel of ['self','exam','backtest']){
    const run=x[channel];if(!run)continue
    if(run.image.error)checks.push(buildErrorRow(r,source,channel))
    for(const q of run.results){
     const fails=[...q.stdout.matchAll(/^--- FAIL: ([^ ]+)/gm)].map(x=>x[1])
     checks.push([catalog[r.task][0],label(r.profile),r.id,source+' '+channel,q.folder,q.round,q.race,q.code,q.timeout,q.oom,q.ms,fails.join(' / '),run.image.id])
    }
   }
  }
 }
 const pairRows=[['口径','比较','前者','后者','完整配对','前通过','后通过','净增','都过','仅后过','仅前过','都未过','缺失','仅后过的题','仅前过的题']]
 for(const [name,rows] of [['主判',d.pairs],['去除构建产物后另验',d.diagnosticPairs]])for(const r of rows){
  const k=r.buckets
  pairRows.push([name,r.name,label(r.left),label(r.right),r.n,r.a,r.b,r.delta,k.both.length,k.gain.length,k.lost.length,k.neither.length,k.missing.length,k.gain.join(' '),k.lost.join(' ')])
 }
 for(const table of [per,checks,pairRows])if(table.some(row=>row.length!==table[0].length))throw Error('inconsistent CSV column count')
 return {'trials.csv':csv(per),'runs.csv':csv(checks),'pairs.csv':csv(pairRows)}
}
