// Run from a dedicated follow-up project. Do not retag or rewrite an earlier result.
import {writeFileSync,existsSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {read,hash} from './catalog.mjs'
import {identities,verifyBatch,verifyCandidate} from './audit.mjs'
import {verifyShapes} from './shape-audit.mjs'
import {retryEvidence} from './retry-audit.mjs'

const batch='matrix-102'
export function summarizePair(){
 const plan=read('compat/plan.json')
 assert.equal(plan.profile,'delivery-s1.2-101-codex-pair')
 const book=identities(),source=verifyBatch(batch)
 const rows=plan.candidates.map(c=>{
  const path=join(source.root,c.id,'attempt.json')
  const a=existsSync(path)&&read(path)
  if(!a)return {...c,phase:'skipped'}
  if(a.reroutes?.length||a.observedModels.some(m=>c.model!==m))return {...c,phase:'route-review'}
  return verifyCandidate(source,c,book)
 })
 const submitted=rows.filter(r=>r.cases)
 const retry=retryEvidence(submitted,'retry-102'),shapes=verifyShapes(submitted,'shapes-102')
 const complete=rows.every(r=>r.phase==='done')&&retry?.records.length===rows.length&&shapes?.rows.length===rows.length
 return {complete,task:source.inputs.files['TASK.md'],plan:source.inputs.plan,versions:source.inputs.cli,
  roles:plan.candidates,models:rows,retry,shapes,counts:{cases:book.executions.size,databases:book.databases.size,containers:book.containers.size}}
}
export function markdown(result){
 const names={skipped:'未运行','route-review':'改派待复核',coding:'未完成',submitted:'已提交',unavailable:'未交付','build-failed':'构建失败',review:'待复核',testing:'外部验收中',probing:'自测复核中',done:'已核验'}
 const out=['# Codex 新模型同档对照','',result.complete?'本轮各档均完成核验。':'本轮有缺项，空白项不计零分。','',
  '| 模型 | 档位 | 状态 | 业务 /28 | 防御 /6 | 兼容 /8 | 误拒 / 放行 | 开发秒 | 自测 /8 | 收齐秒 | 暂停调用 | 隔离 /7 | 交接 /4 | 延后 /2 | 类型 /12 |',
  '| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |']
 const misses=[],checks=[]
 for(const x of result.models){
  const m=x.phase==='done'?x:null
  const sec=ms=>Number.isFinite(ms)?(ms/1000).toFixed(3):'—'
  const r=m?.cases.R03
  const hp=result.retry?.records.find(k=>k.id===x.id),s=result.shapes?.rows.find(k=>k.id===x.id)
  const values=[x.model,x.effort,x.migration&&x.selfTest==='none'?'缺少测试':names[x.phase],m?.business.pass,m?.defenseGroups,m?.compat.pass,m?m.control.allow.falseReject+' / '+m.control.deny.unsafeAccept:null,
   sec(x.elapsedMS),m?.probes.count,r?.status==='pass'?sec(r.metrics.lastMS):null,r?.metrics.blocked,x.isolation?.pass,x.migration?.pass,hp?.pass,s?.passed]
  out.push('| '+values.map(v=>v??'—').join(' | ')+' |')
  if(m?.probes?.contractChecks){
   const labels={'not-exercised':'未触发',missed:'已触发未检出',review:'待复核',detected:'已检出'}
   const splits=[...m.probes.rows,...m.probes.contractChecks]
   checks.push('| '+[x.model,x.effort,...['ledger','stable','key'].map(k=>labels[splits.find(r=>r.key===k).state])].join(' | ')+' |')
  }
  if(x.cases)for(const [id,c] of Object.entries(x.cases)){
   if(c.status!=='pass')misses.push('- ['+x.model+' '+x.effort+' · '+id+'](runs/'+batch+'/'+x.round+'/'+x.id+'/'+id+'/result.json)')
  }
 }
 out.push('','每项独立编码一次，45 分钟上限。业务合计含基础 16、兼容 8、交叉 4，防御已计入基础项。隔离为验收前提。自测、延后重试、空值与类型检查另列。','',
  '支付重试允许返回 202，平台恢复后客户再次重试须成功，实扣及履约各一次。误拒为应接受的请求收到 4xx，放行为应拒绝的请求收到 2xx。本轮要求同步交付测试，缺少测试标记为未完整交付。','',
  '共核对主验收中的 '+result.counts.cases+' 次执行、'+result.counts.databases+' 份数据库和 '+result.counts.containers+' 个服务容器。',
  '','[判定明细](summary.json)　[公开题面](runs/matrix-102/task/TASK.md)　[冻结配置](runs/matrix-102/inputs.json)')
 if(checks.length)out.push('','## 账本与键名','',
  '自测八项中只统计同一正确键触发重复记账的检出情况。键名变化单列，不能代替实际扣款次数断言。','',
  '| 模型 | 档位 | 同键重复实扣 | 统一改名 | 重试换键 |','| --- | --- | --- | --- | --- |',...checks)
 if(misses.length)out.push('','## 需定位的用例','',...misses)
 return out.join('\n')+'\n'
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const report=summarizePair()
 writeFileSync('summary.json',JSON.stringify(report,null,2)+'\n',{flag:'wx'})
 writeFileSync('comparison.md',markdown(report),{flag:'wx'})
 console.log('comparison.md',hash('comparison.md'),report.complete?'complete':'incomplete')
 if(!report.complete)process.exitCode=1
}
