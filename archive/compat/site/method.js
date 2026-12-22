function renderArchitecture(){
 const n=D.tally
 const example=ready.find(m=>m.id==='carbon-medium')||ready.find(m=>m.isolated)||readable[0]
 let intro=head('每次执行都有独立证据','以下四个数字只含新版业务和隔离检查。各项补测与对照的独立执行次数另列。')
 intro+='<div class="stats">'+[['用例执行',n.environments],['独立 SQLite',n.databases],['已回收服务容器',n.containers],['核对的 HTTP 响应',n.http]].map(([label,value])=>'<div><p>'+label+'</p><b>'+nice(value)+'</b></div>').join('')+'</div>'
 intro+='<p class="long">每个变体都有独立执行编号和验收进程。容器使用 UID 65532、只读根目录、无主机挂载、无对外网络，限制为 2 个 CPU、512 MiB 内存和 96 个进程。HTTP 只在容器内回环通信。宿主验收器通过独立管道处理平台调用，订单、扣款和通知写入本题 SQLite。</p>'
 intro+='<p class="long">A 和 B 复用订单号 O-shared、下单键 shared、支付键 P-shared 及事件号 E-shared。A 向 M01 支付 60 分并暂停通知，B 向 M02 支付 90 分且正常通知。用正序、逆序、实际并行三种方式执行，再模拟旧容器通道迟到的应答与写入。</p>'
 if(example){
  const rows=D.groups.isolation.map(k=>{
   const c=example.cases[k],s=c.metrics.signature,z=c.metrics
   const desc=s?esc(s.id+' · '+s.shop+' · '+s.cents+' 分'):'旧回执 '+nice(z.repliesDropped)+' 次 · 旧写入 '+nice(z.requestsDropped)+' 次'
   return [esc(D.labels[k]),'<code>'+esc(c.exec.slice(0,8))+'</code>',desc,label(c.status,results[c.status]),'<a href="'+checkPath(example,k)+'evidence.json">核对记录 ↗</a>']
  })
  intro+='<h3>执行样本　'+esc(fullName(example))+'</h3>'+table(['验收顺序','执行编号前缀','业务指纹或丢弃计数','判定','证据'],rows)
 }
 const c=D.coverage
 intro+='<h3>跨批次复核</h3>'+table(['范围','执行次数','独立库','回收容器','HTTP 交互','生效流水'],c.sections.map(x=>[esc(x.title),...[x.executions,x.executions,x.containers,x.requests,x.effects].map(nice)]),'isotable')+
 '<p class="fine">以上共 '+nice(c.executions)+' 个执行编号、'+nice(c.workers)+' 个进程实例和 '+nice(c.databases)+' 份 SQLite，跨批次无复用。逐一核对 '+nice(c.containers)+' 个服务容器的启动、运行策略、通道失效和回收。重启会增加容器数。首轮原始 16 项和自测容器不在此表内。　<a href="isolation.csv">导出明细 ↗</a></p>'
 show('isolation',intro+'<p class="notice">本轮验证覆盖进程、文件、数据库、通知暂停和迟到消息。容器限额无法消除 Mac 上共享 CPU、磁盘与调度的影响。验收按提交串行执行，仅隔离验证中的并行组同时运行。编码任务可能与验收重叠，不能据此推算生产吞吐量。</p>')
 const method=[
  ['如何比较档位','Low、Medium、High 是四款模型的共同档名。XHigh 另有 Neon 和两款 Astra。Max 与 Ultra 只在 Astra 之间比较。Ultra 按单会话约束关闭自动委派，Persistent 是持续执行模式，未作为独立推理档。'],
  ['输入和预算','每个组合使用独立的临时目录、同一提示、同一 Go 骨架与 45 分钟上限。Codex 和 agy 的工具、内置提示和计量方式存在差异。相同档名只表示选择参数相同。一次提交无法衡量稳定胜率。'],
  ['认定兼容性的条件','受控扩展包括对象 meta 与 x_ 前缀字段。接受空对象、旧数据和补充展示值，同时核实权限、类型、金额与幂等语义。旧读端只取稳定的公开字段。真实线上相邻版本迁移仍需另测。'],
  ['单项如何通过','16 项基础验收内含 6 组防御，每组 2 个变体都通过才计一组。另有 8 组兼容性和 4 组交叉故障。以每项所有断言通过计数。汇总分母为 28，隔离和自测诊断单列。'],
  ['回执的时间基准','按 100 毫秒间隔下单，暂停通知 20 秒。恢复后的 60 秒内每单应恰好送达本单商家，继续观察 120 秒。以平台实际扣款和有效通知对账。退避策略可以用更少的尝试换取更晚到达。'],
  ['证据与复算','按执行编号读取原始日志和数据库，对照摘要与账本。组合清单、题包、镜像、证据文件均有 SHA-256。摘要能发现文件变化，不能独立证明云端模型快照。金额均为合成测试数据。'],
  ['工具记录','Gemini.app 保持原样。使用已登录的本机 Google agy 1.5.32。最初两次非交互命令被拒、骨架未改变，归入环境预检。正式批次采用会话沙箱，限制外部工具。此前消耗单列在摘要 previousAttempts。'],
  ['结论的范围','本轮测一次新开发的交付结果。没有执行三轮统计复测、正式吞吐校准、排障和优化轮，也没有实际账单。适合筛选复测对象，不作统一百分制或代际结论。']
 ]
 show('standards',head('如何复核这份报告','公开任务在模型编码前冻结。业务判据与历史提交使用同一份隔离环境。')+
 '<div class="method">'+method.map(([title,desc])=>'<div><h3>'+title+'</h3><p>'+desc+'</p></div>').join('')+'</div>'+
 '<p class="fine">题面摘要　<code>'+esc(D.task)+'</code><br>验收版本　<code>'+esc(D.protocol)+'</code></p>'+
 '<p class="fine"><a href="../../runs/'+D.batches.codex+'/inputs.json">Codex 输入</a>　<a href="../../runs/'+D.batches.agy+'/inputs.json">agy 输入</a>　<a href="../../compat/plan.json">组合清单</a>　<a href="../../compat/architecture.svg">架构原图</a>　<a href="https://mcnco542zgeh.feishu.cn/wiki/MPWywT0bfiwjO6ktqMecfW7cnFL">飞书方案 ↗</a></p>')
}
setupOverview()
setupShortlist()
showExtraResults()
setupCompare()
setupReplay()
resolvePage()
