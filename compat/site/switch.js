function renderMigration(){
 const s=D.transitions
 const intro='<div class="hero compact"><div><div class="kicker">独立补测　/　不计入 28 项</div><h1>换版本后，重试还能只生效一次吗</h1><p>各取同一款 Astra 在原题与新版题面下的 Medium 提交。服务用原来的业务数据起新容器，分别模拟升级和回滚。每次切换只发生在同一个实验中。</p></div></div>'
 if(!s){show('migration',intro+empty('正在核对切换实验的独立证据。'));return}
 const v=x=>x==='v1'?'旧版':'新版'
 const labelModel=m=>m==='astra62'?'GPT-6.2 Astra':'GPT-6.3 Astra'
 const path=x=>'../../runs/'+s.batch+'/'+x.model+'/'+x.id+'/'
 const testName={public:'普通下单和续付',wallet:'扣款回执丢失',notify:'通知回执丢失',history:'历史事件冲突与重放'}
 const list=s.scenarios
 const switches=list.filter(x=>x.from!==x.to&&!x.bridge)
 const bridge=list.filter(x=>x.bridge)
 const result=x=>label(x.status,results[x.status])
 const cell=(good,v)=>label(good?'pass':'fail',v)
 const stats='<div class="stats">'+[[s.controls,'同版重启对照'],[s.handovers,'直接切换版本'],[s.bridged,'额外复用原业务键']].map(([k,t])=>'<div><p>'+t+'</p><b>'+k.passed+'<small>/ '+k.total+' 通过</small></b></div>').join('')+'</div>'
 const rows=[]
 for(const model of ['astra62','astra63'])for(const from of ['v1','v11']){
  const f=k=>switches.find(x=>x.model===model&&x.from===from&&x.test===k)
  const w=f('wallet'),n=f('notify'),h=f('history')
  rows.push([labelModel(model),v(w.from)+' → '+v(w.to),result(f('public')),cell(w.charges===1,w.charges+' 笔 · '+w.cents+' 分'),
    cell(n.notifications===1,n.notifications+' 次'),cell(h.status==='pass',h.conflict+' / '+h.duplicate)])
 }
 const panel='<article>'+head('同一个订单号，四种切换结果','每行是四项独立实验。钱包只应实扣一笔 60 分，商家只应收到一次有效通知。')+
 table(['模型','镜像切换','普通续付','扣款丢回执','通知丢回执','冲突 / 原事件'],rows)+
 '<p class="fine">回调最后一列按先后顺序显示两个 HTTP 状态。复用原事件号却改变成功标记，应返回 409。再发送原始事件应返回 200。每次实验都重新创建数据库。</p>'+
 '<p class="notice">两份源码由同一模型在不同题面下独立生成。原题没有要求沿用另一份提交的私有存储格式或业务键，所以这里反映的是部署兼容风险，不能据此给任一模型追溯扣分。Gemini 缺少同条件的原题提交，本次不推断其切换表现。</p></article>'
 const keyRows=bridge.map(b=>{
  const raw=switches.find(x=>x.model===b.model&&x.from===b.from&&x.test===b.test)
  const wallet=b.test==='wallet'
  return [labelModel(b.model),v(b.from)+' → '+v(b.to),wallet?'扣款':'通知','<code>'+esc(raw.keys[0])+'</code>',
   '<code>'+esc(raw.keys[1])+'</code>',wallet?raw.charges+' 笔':raw.notifications+' 次',cell(b.status==='pass',wallet?b.charges+' 笔':b.notifications+' 次')]
 })
 const bed='<article>'+head('把平台收到的键放在一起看','将每笔合成订单号替换为 {id}，保留平台实际收到的键格式。')+
 table(['模型','方向','操作','首次业务键','重试业务键','直接切换','沿用首次键'],keyRows)+
 '<div class="method">'+[
 ['第一步，先让业务生效','平台先实扣或实际通知，再暂扣回执。受测服务未确认结果前就被终止，保留同一份订单和已生效流水。'],
 ['第二步，换镜像并重试','旧通道失效。新容器读取订单后，客户用完全相同的请求键重试支付，或由服务自行补发通知。平台仍按服务提供的业务键去重。'],
 ['第三步，另开对照','在全新实验中，单独让平台对同一订单和操作沿用已经生效的首次键。上表最后一列只表示这一控制的结果，未改动提交源码。'],
 ['上线前要补齐的约定','将扣款和履约操作的标识持久化，固定跨版本格式，并验证事件记录的新旧读写。真实系统还需区分同一订单的多次合法支付、退款与分批履约。']
 ].map(([a,b])=>'<div><h3>'+a+'</h3><p>'+b+'</p></div>').join('')+'</div></article>'
 const detail='<article id="drillDetails">'+head('逐项切换证据','每次实验核验两个容器的镜像摘要、通道切换时刻、同一数据库中的流水和最终订单。')+
 list.map(x=>'<details><summary><div>'+labelModel(x.model)+'　'+v(x.from)+' → '+v(x.to)+'　'+testName[x.test]+(x.bridge?' · 沿用首次键':'')+'</div><div>'+result(x)+'</div></summary>'+
 '<div class="proof">'+(x.failed.length?'<div class="issue">'+esc(x.failed.join('，'))+'</div>':'全部断言成立。')+
 '<div>实扣 '+x.charges+' 笔，合计 '+x.cents+' 分，商家有效通知 '+x.notifications+' 次。</div><p>执行编号 <code>'+x.case_exec_id+'</code></p><p><a href="'+path(x)+'result.json">断言与键记录</a>　<a href="'+path(x)+'evidence.json">平台事件</a>　<a href="'+path(x)+'store.sqlite">独立数据库</a></p></div></details>').join('')+'</article>'
 const converted=D.history
 let history=''
 if(converted){
  const paired=converted.entries.map(entry=>{
   const raw=switches.find(k=>k.model==='astra62'&&k.test==='history'&&k.from===entry.steps[0])
   const link='../../runs/'+converted.batch+'/'+entry.id+'/'
   return [entry.steps.map(v).join(' → '),raw.conflict+' / '+raw.duplicate,
    ...entry.replays.map(p=>p.conflict+' / '+p.duplicate),'<a href="'+link+'result.json">'+result(entry)+'</a>　<a href="'+link+'evidence.json">流水</a>']
  })
  history='<article id="historyCard">'+head('旧事件能否在换版和回滚之后继续去重','GPT-6.2 Astra Medium 的两份实现分别用按事件号索引的对象和数组保存历史。另开两个环境，在停机后转换已知格式，完成两个方向的往返验证。')+
   table(['切换顺序','直接切换','转换后旧事件','回切后旧事件','回切后新事件','复核'],paired)+
   '<p class="fine">每格显示同号改内容与原样重试的 HTTP 状态，预期 409 / 200。直接切换列引用上方原始单程实验。另一次实验先写入成功事件，切换后再接收一条明确为 false 的新事件，回切后同时核对两者。每次切换只转换本题的事件记录，核对公开字段和真实流水不变。</p>'+
   '<p class="fine">这项离线转换只适用于本次两种已知数据格式。它不覆盖混部时的并发双写。<a href="event-history.csv">导出事件明细 ↗</a>　<a href="../../compat/history-codec.mjs">查看转换规则 ↗</a></p></article>'
 }
 show('migration',intro+stats+panel+bed+history+'<article id="effortSwap" hidden></article>'+detail)
 includeSwaps()
 if(location.hash==='#migration/effort'&&D.swaps)requestAnimationFrame(()=>$('effortSwap').scrollIntoView())
}
