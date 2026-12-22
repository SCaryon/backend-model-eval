import {eligibleModels} from './site/choice.mjs'
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const number=x=>Number.isFinite(x)?x.toLocaleString('zh-CN'):'—'
const secs=(ms,d=1)=>Number.isFinite(ms)?(ms/1000).toFixed(d):'—'
const levels={low:'Low',medium:'Medium',high:'High',xhigh:'XHigh',max:'Max',ultra:'Ultra'}
const short=m=>m.name.replace('Gemini 4 ','').replace(' Astra','')
const page=(i,topic,title,sub,body)=>'<div class="sheet"><div class="ph"><span>后端工程评测　 /　'+topic+'</span><span>2026.12.17　上海时间</span></div><h1>'+esc(title)+'</h1><p class="pdeck">'+esc(sub)+'</p>'+body+
 '<div class="pf"><span>外卖订单服务　·　单机实验　 /　种子 101</span><span>0'+i+'　 /　07</span></div></div>'
const grid=(headers,rows,cls='')=>'<table class="'+cls+'"><thead><tr>'+headers.map(s=>'<th>'+s+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table>'
const tr=(cells,cls='')=>'<tr class="'+cls+'">'+cells.map(c=>'<td>'+c+'</td>').join('')+'</tr>'
const kpis=items=>'<div class="pkpis">'+items.map(([value,title])=>'<div><b>'+value+'</b>'+title+'</div>').join('')+'</div>'
const tile=(title,text)=>'<div><h3>'+title+'</h3><p>'+text+'</p></div>'
const note=msg=>'<p class="pnote">'+msg+'</p>'
const box=(msg,alert=false)=>'<div class="pbox '+(alert?'warn':'')+'"><p>'+msg+'</p></div>'
const show=m=>m?.phase==='done'
export function brief(D,svg){
 const t=D.tally,done=D.models.filter(show),all=D.models
 const matrix=D.serviceNames.map(name=>'<tr><td>'+name+'</td>'+D.efforts.map(k=>{
  const m=all.find(m=>m.name===name&&m.effort===k)
  if(!m)return '<td>—</td>'
  if(!show(m))return '<td>未核验</td>'
  return '<td class="'+(m.business.pass===28?'ok':'warn')+'"><b>'+m.business.pass+'/28</b>'+secs(m.elapsedMS)+' 秒</td>'
 }).join('')+'</tr>')
 const overview=page(1,'实验摘要','后端模型多档实测',
 '四款模型按相同 Go 契约各自编写订单服务。每个档位独立交付一次，核查交易、异常拦截、版本兼容和资金流水。所有数字均来自本机的合成订单实验。',
 kpis([[t.complete+' / '+t.planned,'完成核验的组合'],[t.full+' / '+t.complete,'业务项全部通过'],[number(t.environments),'独立用例执行']])+
 '<h2>模型与推理档位</h2>'+grid(['模型',...Object.values(levels)],matrix,'pgrid')+
 note('每格上行为业务通过数，下行为开发耗时。横线代表当前账号未提供该档位。不同工具的同名档位不保证相同的计算预算。')+
 '<h2>本轮值得关注的差别</h2>'+D.notes.map(n=>'<div class="pfind"><strong>'+esc(n[0])+'</strong><p>'+esc(n[1])+'</p></div>').join('')+
 box('每个组合只有一次提交。第 3 页给出选档示例，第 4 页复核超时重试的判分边界，第 5 至 6 页核查两种服务替换方式下的实际流水。'))
 const rule=[...all].sort((a,b)=>D.serviceNames.indexOf(a.name)-D.serviceNames.indexOf(b.name)||D.efforts.indexOf(a.effort)-D.efforts.indexOf(b.effort))
 const rows=rule.map((m,i)=>{
  const boundary=i&&rule[i-1].name!==m.name
  const p=show(m),r=m.cases?.R03?.metrics
  const fields=[short(m),levels[m.effort],secs(m.elapsedMS),p?m.business.pass+'/28':'—',p?m.base.pass:'—',p?m.compat.pass:'—',p?m.mixed.pass:'—',p?m.defenseGroups:'—',
   p?(m.probes?.count==null?(m.selfTest==='none'?'未交':'待核'):m.probes.count+'/8'+(m.probes.uncertain?'*':'')):'—',
   p?(m.recovery?.firstSecond??'—'):'—',p&&m.cases.R03.status==='pass'?secs(r.lastMS,3):'—',p?number(r.blocked):'—']
  return '<tr class="'+(boundary?'boundary':'')+'">'+fields.map((v,k)=>'<td class="'+(k===3&&v!=='28/28'?'warn':'')+'">'+esc(v)+'</td>').join('')+'</tr>'
 })
 const detailed=page(2,'分档数据','从编码到送达，各档实际表现',
 '每份提交使用独立工作目录，限时 45 分钟。开发耗时包括模型推理、文件操作和本机自测。外部验收与故障观察用时另计。',
 grid(['模型','档位','开发秒','业务','基础','兼容','交叉','防御','自测','首秒','收齐秒','暂停调用'],rows,'pres')+
 note('业务合计 28 项，含基础 16 项、兼容 8 组、交叉 4 组。防御 6 组已计入基础项。自测单独列出，未交代表没有附带测试，星号表示部分缺陷的判定需复核。')+
 '<div class="prow2">'+tile('首秒和收齐时间','首秒列是恢复后 1 秒内的有效回执数。12 家店共 120 单，须在 60 秒内收齐，再观察 120 秒核对重复履约。')+
 tile('怎样看暂停调用','记录中断期间被挡住的通知调用。过于密集的重试会增加故障期间的下游负载，恢复时间和调用次数要一起看。')+'</div>'+
 box('本轮按提交串行验收，编码与验收可能重叠。同一台 Mac 上的调度和网络等待都会影响耗时。这些数据只描述本轮运行，未用于生产吞吐评分。'))
 const examples=[
  ['只要求原验收全过',0,60,Infinity],
  ['自测至少检出 7 种',7,60,Infinity],
  ['自测检出全部 8 种',8,60,Infinity],
  ['至少 7 种，2 秒内，至多 1,500 次',7,2,1500],
  ['全部 8 种，2 秒内，至多 1,500 次',8,2,1500]
 ].map(([name,hits,seconds,blocked])=>{
  const matches=eligibleModels(D,{gate:'strict',hits,seconds,blocked})
  const m=matches[0]
  return tr([name,matches.length,m?short(m)+' '+levels[m.effort]:'无',m?secs(m.elapsedMS):'—',
   m?secs(m.cases.R03.metrics.lastMS,3):'—',m?number(m.cases.R03.metrics.blocked):'—'])
 })
 const guidance=page(3,'选择档位','把交付时间和维护要求放在一起看',
 '下面五组条件都要求原验收全过、隔离证据有效。先按条件筛选，再取本轮开发耗时最短的一份。可在交互报告里调整条件，查看所有入选提交。',
 '<h2>在不同条件下，谁先完成开发</h2>'+
 grid(['附加条件','份数','本轮最快','开发秒','收齐秒','暂停调用'],examples,'exampleGrid')+
 note('2 秒为收齐 120 笔回执的时限，1,500 次为暂停 20 秒时的调用上限。两者仅供筛选举例，不影响原验收。')+
 '<h2>同一模型升档后，哪些指标变了</h2>'+
 D.guidance.map(([name,body])=>'<div class="pfind"><strong>'+esc(name)+'</strong><p>'+esc(body)+'</p></div>').join('')+
 box('上述时间包括平台等待，未作成本换算。建议先固定可接受的重试量、恢复时限和测试要求，再对候选档位重复同题。对关键业务，发布前还需验证跨版本幂等和历史数据。'))
 const known=done.filter(m=>m.probes?.rows)
 const hits=D.serviceNames.map(name=>{
  const entries=known.filter(r=>r.name===name)
  return tr([name,entries.length,...Object.keys(D.probeNames).map(k=>entries.length?entries.filter(m=>m.probes.rows.find(x=>x.key===k)?.detected).length:'—')])
 })
 const problem=done.flatMap(m=>Object.keys(m.cases).filter(k=>!D.groups.isolation.includes(k)&&m.cases[k].status==='fail').map(k=>short(m)+' '+levels[m.effort]+' 的 '+k))
 const retry=D.retries?.records.find(x=>x.id==='carbon-low')
 const statement=retry?.pass===2&&retry.pending===2?
  'Carbon Low 两次超时后立即重试都报 202，原验收要求 200。另开环境加入第 1.4 秒的重试，两组均为 202 → 202 → 200，仅实扣一笔、通知一次。原分保留，补测另列。':
  problem.length?'未通过项含 '+problem.slice(0,4).join('、')+'。可在交互报告中查看对应断言与流水。':'自测检出与跨版本切换能补充区分度。'
 const observations=D.shapes?'另测空值与错误类型，'+D.shapes.complete+'/'+D.shapes.rows.length+' 份提交通过 12 对输入。':''
 const controls=page(4,'防御与兼容','兼容性与防御性编程',
 '配对用例先发送合法请求，再改变一个关键条件，最后确认正常操作仍能恢复。响应码、持久化订单、钱包和商家回执须同时符合约定。',
 kpis([[t.falseReject+' / '+number(t.allowed),'合法请求误拒'],[t.unsafe+' / '+number(t.denied),'非法请求放行'],[known.length+' / '+t.complete,'自测对照稳定通过']])+
 '<h2>新旧客户端分别能做什么</h2>'+grid(['场景','应当继续成功','必须识别的异常'],[
 tr(['下单与重试','新增展示信息、改变键顺序或客户端报价','数量类型错误，同键改变业务内容']),
 tr(['支付与确认','旧版空对象或新版可选扩展','夹带金额或商家身份，越权确认']),
 tr(['事件回调','显式 false、迟到失败、扩展变更','缺失成功标记，冲突事件号或错误金额']),
 tr(['重启与历史数据','旧订单无 extra 仍能读写和续付','跨重启丢失幂等语义或重复扣款'])
 ],'explain')+note('误拒和放行分别统计合法请求收到 4xx、非法请求收到 2xx。错误状态码、缺字段、状态不符等另列，两个数字都为零也不能替代全部断言。')+
 '<h2>自带测试能够稳定检出的缺陷</h2>'+
 grid(['模型','有效份数','计价','冲突','误报已付','换键','回退','拒扩展','拒旧端','放行'],hits,'sm')+
 note('每列为检出该缺陷的提交份数。只纳入无缺陷版连续通过 3 次的自测。注入单一缺陷后，3 次失败均要有相同测试名和断言行。各模型档位数不同，不能按命中总数直接排名。')+
 box(esc(statement))+
 '<h2>补充验证与旧题回放</h2><p>'+observations+'旧题的两份 Astra Medium 均过原有 16 项。按新契约补测各过 5/8 组，支付和确认误拒扩展，还放行了字符串 meta。旧成绩保留。</p>')
 const drill=D.transitions
 const upgradeRows=[]
 if(drill){
  for(const model of ['astra62','astra63'])for(const from of ['v1','v11']){
   const row=drill.scenarios.filter(x=>x.model===model&&x.from===from&&x.from!==x.to&&!x.bridge)
   const pick=k=>row.find(x=>x.test===k)
   const pay=pick('wallet'),notify=pick('notify'),history=pick('history')
   const stamp=key=>pick(key).status==='pass'?'通过':'需处理'
   upgradeRows.push(tr([model==='astra62'?'GPT-6.2':'GPT-6.3',from==='v1'?'旧到新':'新到旧',stamp('public'),
     pay.charges+' 笔 / '+pay.cents+' 分',notify.notifications+' 次',history.conflict+' / '+history.duplicate]))
  }
 }
 const summary=drill?'同版重启对照通过 '+drill.controls.passed+'/'+drill.controls.total+'。在两类已生效但回执丢失的跨版本测试中，钱包重复扣款 '+drill.doubleDebit+'/4、商家重复收单 '+drill.doubleNotify+'/4。':'切换演练的独立记录还在核对中。'
 const transition=page(5,'服务版本切换','同版重启通过，换版后还安全吗？',
 '对两代 Astra 分别取原题和新题的 Medium 提交。两份源码为独立生成，未共享私有存储规范。用相同模型的两份镜像在一份用例库上轮换，模拟升级与回滚。此项不回扣原成绩。',
 '<div class="timelinePrint"><div><b>01　先让操作生效</b><p>钱包已扣 60 分或商家已收单，平台暂不向原服务返回回执。</p></div><div><b>02　换掉服务镜像</b><p>停用旧通道，启动另一版服务。仅保留这项实验的订单和流水。</p></div><div><b>03　重试并核账</b><p>复用原客户请求键，按实际金额、回执份数和事件冲突判定。</p></div></div>'+
 '<h2>四种切换分别核对</h2>'+grid(['模型','方向','公共字段','扣款丢回执','通知丢回执','冲突 / 原事件'],upgradeRows,'sm')+
 note('每行汇总四次独立实验。扣款列期望一笔 60 分，通知列期望一次。回调列依次为同事件号改内容、原事件重投的 HTTP 状态，期望 409 / 200。')+
 box(summary,true)+
 '<h2>为什么需要跨版本契约</h2><p>幂等判断取决于平台实际收到的业务键。换版若改变生成规则，同一请求可能被平台当成新操作。即使金额、订单号、客户请求键都没变，HTTP 返回也正常，最终账本仍可能出错。</p>'+
 '<h2>另开环境验证修复思路</h2><p>'+(drill?'独立对照中，平台在相同订单、相同操作的重试上沿用首次已记录的业务键。单扣款、单通知场景通过 '+drill.bridged.passed+'/'+drill.bridged.total+'。':"按订单和操作恢复已记录的业务键，单独核对外部流水。")+'受测源码保持冻结。这只适用于本题每单一次的操作，生产还要区分多次合法扣款、分账、退款及不同履约批次。</p>'+
 (D.history?'<p class="pconvert">GPT-6.2 的事件历史从对象变为数组。额外停机转换这两种格式，换版后补入一条失败事件，再回切核对两代事件，往返验证通过 '+D.history.passed+'/'+D.history.count+'。未测试双版本同时写入。</p>':'')+
 note('更稳妥的发布条件是持久化稳定操作标识，规定新旧版本兼容的事件存储格式，并在升级和回滚两个方向复测。没有配套原题提交的模型未参加此项。'))
 const s=D.swaps
 const score=x=>x?x.passed+' / '+x.total:'—'
 const repeats=x=>x?x.repeated+' / '+x.total:'—'
 const roll=rule.filter(m=>m.effort!=='medium').map((m,i)=>{
  const trials=(s?.records||[]).filter(x=>x.eligible&&x.from!==x.to&&[x.from,x.to].includes(m.id))
  const calc=(test,filter)=>{
   const pair=trials.filter(x=>x.test===test)
   return pair.length?pair.filter(filter).length+' / '+pair.length:'—'
  }
  const keys=x=>x.keys[0]!==x.keys[1]
  return tr([short(m),levels[m.effort],calc('wallet',keys),calc('wallet',x=>x.repeated),
   calc('notify',keys),calc('notify',x=>x.repeated)],i&&m.effort==='low'?'boundary':'')
 })
 const ex=s?.records.find(x=>x.from==='carbon-medium'&&x.to==='carbon-low'&&x.test==='wallet'&&x.eligible&&x.repeated&&x.keys.every(k=>k.length<=22))||
  s?.records.find(x=>x.from!==x.to&&x.test==='wallet'&&x.eligible&&x.repeated&&x.keys.every(k=>k.length<=22))
 const describe=id=>levels[all.find(m=>m.id===id).effort]
 const diagnosis=ex?esc(ex.model+' 从 '+describe(ex.from)+' 的实现换到 '+describe(ex.to)+'，扣款键从 '+ex.keys[0]+' 变为 '+ex.keys[1]+'。同一笔 60 分订单最终实扣 '+ex.cents+' 分。'):'以订单号为依据重试时，服务传给平台的标识必须跨版本保持稳定。'
 const sameTask=page(6,'同题重写','同一模型的两份实现能安全接替吗？',
 '固定模型和题面，将每个其他档位生成的服务与本模型 Medium 提交双向替换。分别在钱包实扣、商家收单后截住回执。新进程接手已有订单，按实际流水核对。',
 kpis([[score(s?.controls),'同一提交重启通过'],[repeats(s?.wallet),'有重复扣款的切换'],[repeats(s?.notify),'有重复通知的切换']])+
 '<h2>每行都与同模型的 Medium 双向切换</h2>'+
 grid(['模型','另一档位','扣款键变化','重复扣款','通知键变化','重复通知'],roll,'pswap')+
 note('分母为控制条件成立的切换方向数。键变化指平台收到的标识与首次提交的不同。重复生效按实际扣款或有效履约超过一次计。每个方向、每种故障单独起库。')+
 box(diagnosis,true)+
 '<h2>相同镜像，沿用首次操作标识再验一次</h2><p>'+(D.retained?'直接替换通过 '+s.direct.passed+'/'+s.direct.total+'。另起独立环境，平台按订单和操作沿用首次生效的键，通过 '+D.retained.passed+'/'+D.retained.total+'，覆盖原先失败的 '+D.retained.restored+' 项。':'')+'这项实验只适用于每单一次扣款和履约。它反映重写后部署的风险，单独调整模型参数不会更换正在运行的服务。</p>')
 const architecture=page(7,'架构与复算','每个用例从独立状态开始',
 '只共享冻结规则与只读镜像。每次执行有独立编号、验收进程、故障开关、通信管道和 SQLite 文件。受测服务仅通过容器内回环 HTTP 与约定的平台接口工作。',
 svg+
 note('主验收及隔离检查共 '+number(t.environments)+' 次。连同旧题补测与各项独立实验，共查重 '+number(D.coverage.executions)+' 个执行编号、'+number(D.coverage.databases)+' 份数据库和 '+number(D.coverage.containers)+' 个已回收的服务容器。原始首轮和自带测试另计。')+
 '<div class="prow2">'+tile('怎么发现串扰','A、B 使用相同订单号、请求键和事件号，金额为 60 分和 90 分，仅暂停 A。正序、逆序、并行核账，再检查迟到的旧应答和写入。')+
 tile('运行时边界','容器断开外网，无挂载、只读根目录、非特权用户，限制 2 个 CPU、512 MiB 内存和 96 个进程。不能消除主机资源争用。')+
 tile('工具差异','Gemini 使用本机 agy 1.5.32，Astra 使用 Codex CLI。两个工具的系统配置不同。Ultra 按单会话约束关闭自动委派。服务端快照不可独立验证。')+
 tile('记录如何追溯','报告逐项复核订单、钱包、通知和证据文件摘要。旧题附加测试、环境失败和缺证项单列。未做三轮统计、正式压测或费用结算。')+'</div>'+
 box('查证时可打开本次实测的交互报告，进入“逐项对照”，展开用例即可定位断言与流水。下单、扣款和履约均为本机模拟，未调用实际支付服务。'))
 return '<div class="hardcopy">'+overview+detailed+guidance+controls+transition+sameTask+architecture+'</div>'
}
