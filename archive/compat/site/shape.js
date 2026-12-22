const routeName={create:'下单',pay:'支付',confirm:'确认',event:'回调'}
const variantLabel=t=>routeName[t.route]+' · '+t.field+' = '+JSON.stringify(t.bad)
const retryExamples=m=>D.retries?.records.find(r=>r.id===m.id)?.examples
function showRetryPair(){
 const available=pair.some(retryExamples)
 $('retryProof').hidden=!available
 if(!available)return
 const scenarios=[['retry-before','扣款前超时'],['retry-after','实扣后丢失回执']]
 const resultsTable=scenarios.map(([id,title])=>{
  const item=(title,fn)=>[title,m=>{
   const x=retryExamples(m)?.find(x=>x.id===id)
   return x?fn(x,m):'未测'
  }]
  const link=(x,m)=>'../../runs/'+D.retries.batch+'/'+m.id+'/'+x.id+'/'
  return '<h3>'+title+'</h3>'+compareRows([
   item('原验收 · 立即重试',x=>label(x.original,'HTTP '+x.originalRetry+' · '+results[x.original])),
   item('复核 · 首次 → 立即 → 延后',x=>'<strong>'+[x.first.status,x.immediate.status,x.late.status].join(' → ')+'</strong>'),
   item('首次 / 立即重试耗时',x=>x.first.elapsedMS.toFixed(1)+' / '+x.immediate.elapsedMS.toFixed(1)+' ms'),
   item('延后重试发出时刻',x=>'首次发起后 '+x.late.startMS.toFixed(1)+' ms'),
   item('累计钱包调用次数',x=>[x.first,x.immediate,x.late].map(a=>a.debitCalls).join(' → ')),
   item('实扣 / 有效通知',x=>x.final.charges+' 笔 / '+x.final.receipts+' 次'),
   item('复核判定与证据',(x,m)=>'<a href="'+link(x,m)+'result.json">'+label(x.status,results[x.status])+'</a>　<a href="'+link(x,m)+'evidence.json">流水</a>')
  ])
 }).join('')
 show('retryProof',head('支付结果未明时，立即重试和延后重试有什么差别','原验收要求第一次重试返回 200，累计调用钱包两次。题面允许结果未明时在 500 毫秒内返回 202。下表保留原判定，并另开环境复核。')+
  resultsTable+'<p class="fine">补测固定同一用户和支付键。平台在约 1.1 秒后结束超时调用。客户立即重试后，还会在距首次请求至少 1.4 秒时再试一次。前一次仍未完成时允许继续报告待核实，等待期间服务不得主动发起新扣款。最终应只实扣一笔 2,970 分，只通知一次，查询与持久化状态须相符。</p>')
}
function showShapePair(){
 const data=D.shapes
 const rows=pair.map(m=>data?.rows.find(x=>x.id===m.id))
 $('shapes').hidden=!data||!rows.some(Boolean)
 if($('shapes').hidden)return
 const tableRows=data.trials.map(t=>[esc(variantLabel(t)),m=>{
   const c=rows[pair.indexOf(m)]?.cases.find(x=>x.id===t.id)
   if(!c)return '未测'
   const path='../../runs/'+data.batch+'/'+m.id+'/'+t.id+'/result.json'
   const txt=(c.negative??'—')+(c.dirty?' · 有副作用':' · '+results[c.status])
   return '<a href="'+path+'" title="打开本次请求的独立证据">'+label(c.status,txt)+'</a>'
 }])
 const summary=m=>{
  const s=rows[pair.indexOf(m)]
  return s?s.passed+'/12，误拒 '+s.summary.allow.falseReject+' 次':'未测'
 }
 show('shapes',head('额外配对测试 · 省略、空值和类型错误','单独复用已冻结的镜像。按已公开的 v1.1 契约校验显式 null、数组和小数。每项从新环境开始，点击返回值查看断言。')+
  compareRows([['配对通过数',summary],...tableRows],'')+
  '<p class="fine">每项先验证旧请求，随后发送只改动一个受约束字段的非法请求，预期 422 且无副作用。最后修正该字段，保留可空扩展与未知展示值，核对合法请求和账本。此项扩展在首批提交之后确定，单列观察。</p>')
}
function showExtraResults(){
 const d=D.shapes,t=D.transitions,r=D.retries
 if(!d&&!t&&!r){$('extras').hidden=true;return}
 let row=''
 if(r){
  const affected=r.records.filter(x=>x.examples.some(e=>e.original!=='pass'||e.status!=='pass'))
  const detail=affected.map(x=>{
   const m=find(x.id)
   return '<button class="textlink" data-model="'+m.id+'">'+esc(fullName(m))+'</button> 复核通过 '+x.pass+'/2，立即重试仍报 202 的有 '+x.pending+'/2'
  }).join('。')
  row+='<h3>延后重试　'+r.passed+' / '+r.records.length+' 份提交通过两种超时</h3><p>原验收要求立即重试成功。如果上一笔调用仍未结束，题面也允许在 500 毫秒内返回 202。补测增加一次延后重试，再核对是否只实扣一笔、只通知一次。</p>'+
   (detail?'<p class="notice">'+detail+'。点击提交查看三次响应与钱包流水。</p>':'')+
   '<p class="fine"><a href="retry.csv">导出超时复核 ↗</a></p>'
 }
 if(d){
  const changed=d.rows.filter(r=>r.passed<12)
  const bad=changed.map(x=>'<button class="textlink" data-model="'+x.id+'">'+esc(fullName(find(x.id)))+'（'+x.passed+'/12）</button>').join('、')
  row+='<h3>类型与空值　'+d.complete+' / '+d.rows.length+' 份提交全部通过</h3><p>旧客户端可以省略扩展，x_ 字段允许 null，已经声明为对象的 meta 则须按对象处理。每份提交另跑 12 对输入，覆盖下单、回调、支付和确认。</p>'+
   (bad?'<p>存在未通过项的提交有 '+bad+'。</p>':'')+'<p class="fine"><a href="shape-pairs.csv">导出扩展断言 ↗</a></p>'
 }
 if(t)row+='<h3>升级与回滚　'+t.handovers.passed+' / '+t.handovers.total+' 个直接切换场景通过</h3><p>同版重启对照通过 '+t.controls.passed+'/'+t.controls.total+'。在原服务已执行、回执丢失后换版，'+t.doubleDebit+'/4 个扣款场景出现第二笔实扣，'+t.doubleNotify+'/4 个通知场景出现重复通知。该实验仅覆盖有两份配套提交的 Astra Medium。</p><p class="fine"><a href="#migration">查看切换过程与幂等键差异 →</a>　<a href="transitions.csv">导出切换明细 ↗</a></p>'
 if(D.swaps)row+='<h3>同题切换　'+D.swaps.direct.passed+' / '+D.swaps.direct.total+' 次直接替换通过</h3><p>以 Medium 为基准双向替换同一模型的独立实现。' + (D.retained?'平台为同一订单的同一操作沿用首次生效的幂等键后，另一次复验通过 '+D.retained.passed+'/'+D.retained.total+'。':'')+'此处测试代码重新部署的风险。</p><p class="fine"><a href="#migration/effort">查看四款模型的切换实测 →</a></p>'
 show('extras',head('常规验收以外的风险','以下复核均在最初方案之外新增，不更改 28 项原验收的结果。')+row)
}
