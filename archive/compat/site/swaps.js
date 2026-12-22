function includeSwaps(){
 const data=D.swaps,kept=D.retained
 if(!data)return
 const format=x=>x.repeated+' / '+x.total
 const agg=data.perFamily.map(x=>{
  const rows=kept?.records.filter(r=>r.model===x.model)
  return [esc(x.model),x.controls.passed+' / '+x.controls.total,format(x.wallet),format(x.notify),x.direct.passed+' / '+x.direct.total,
   rows?rows.filter(k=>k.status==='pass').length+' / '+rows.length:'—']
 })
 const filter='<div class="sectionhead"><div><h3>两个方向逐项核对</h3><p>分别查看实扣、商家收单和每次服务实际传给平台的键。点击结果打开断言和原始证据。</p></div>'+
  '<label>切换对象 <select id="swapSelect">'+data.perFamily.map((r,i)=>'<option value="'+i+'">'+esc(r.model)+'</option>').join('')+'</select></label></div>'
 show('effortSwap',head('同一题面下，换一份实现会怎样','把同一模型的 Medium 提交与其他各档的独立提交轮换。每个方向分别模拟已扣款和商家已收单但回执丢失。只换服务镜像，各次实验间不共享数据库。')+
  table(['模型','同提交重启通过','重复扣款 / 实验','重复通知 / 实验','直接替换通过','沿用首次键通过'],agg)+
  (kept?'<p class="notice">直接替换通过 '+data.direct.passed+'/'+data.direct.total+'。另起环境，两个服务镜像与故障位置保持相同。让平台为同一订单的同一操作沿用已生效的业务键，通过 '+kept.passed+'/'+kept.total+'。原先未通过的 '+kept.restored+' 项全部恢复，原本通过的项目中有 '+kept.lost+' 项退步。仅适用于本题一次扣款、一次通知的约定。<a href="retained-key.csv">核对复验明细 ↗</a></p>':'')+
  '<p class="fine">每种操作先验证两端各自重启。只统计对照通过且能核实故障和重试的实验。另有 '+data.excluded+' 项未纳入。重复次数指发生重复生效的实验数。<a href="effort-switch.csv">导出全部切换证据 ↗</a></p>'+
  filter+'<div id="effortRows"></div>'+
  '<p class="notice">这里替换的是两份独立生成的服务实现。实验展示了重新实现时需保留的业务约定。单独调整模型参数不会改变已部署的代码。两个档位独立开发时都没有拿到对方的私有键格式，本项单列观察。</p>')
 $('effortSwap').hidden=false
 const render=()=>{
  const family=data.perFamily[Number($('swapSelect').value)].model
  const records=data.records.filter(x=>x.model===family)
  function part(x){
   const a=effort[find(x.from).effort],b=effort[find(x.to).effort],wallet=x.test==='wallet'
   const title=a+' → '+b+'　'+(wallet?'扣款':'通知')+'回执丢失'
   const text=wallet?x.charges+' 笔 · '+x.cents+' 分':x.receipts+' 次'
   const dir='../../runs/'+data.batch+'/'+x.id+'/'
   const control=kept?.records.find(k=>k.id===x.id)
   const proof=control?'../../runs/'+kept.batch+'/'+control.id+'/':''
   const paired=control?'<p>同条件下沿用 <code>'+esc(control.used)+'</code> 的独立实验　'+label(control.status,results[control.status])+'　实扣 '+control.cents+' 分，商家收单 '+control.receipts+' 次。<a href="'+proof+'result.json">判定</a>　<a href="'+proof+'evidence.json">流水</a>　<a href="'+proof+'store.sqlite">数据库</a></p>':''
   const tag=x.eligible?label(x.status,text):label('review','待复核')
   return '<details><summary><div>'+esc(title)+'</div><div>'+tag+'</div></summary><div class="proof">'+
    '<div class="opkeys"><span>首次调用　<code>'+esc(x.keys[0]??'—')+'</code></span><span>重试调用　<code>'+esc(x.keys[1]??'—')+'</code></span></div>'+
    '<p>合成订单 60 分。支付响应 '+esc(x.payments.join(' → '))+'。实际扣款 '+x.charges+' 笔，共 '+x.cents+' 分，商家有效收单 '+x.receipts+' 次。</p>'+
    '<p>执行编号 <code>'+esc(x.exec)+'</code></p><p><a href="'+dir+'result.json">判定与键记录</a>　<a href="'+dir+'evidence.json">事件流水</a>　<a href="'+dir+'store.sqlite">数据库</a></p>'+paired+'</div></details>'
  }
  const direct=records.filter(x=>x.from!==x.to),controls=records.filter(x=>x.from===x.to)
  show('effortRows',direct.map(part).join('')+'<h3>同提交重启对照</h3>'+controls.map(part).join(''))
 }
 $('swapSelect').onchange=render
 render()
}
