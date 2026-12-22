# 商家系统 · 集成接口

每个进程用 `./service 数据文件` 启动，首次文件不存在。标准输入、输出逐行 JSON，顺序处理。返回后进程可能结束，用原数据重开或升级。每次请求含 op，订单相关请求含 id。返回 code 为 ok、unsupported（未知操作或不支持版本）、missing（不存在）、conflict（业务冲突）。失败不改变记录。数量为 SKU 到正整数的映射，省略零，空映射为 {}。

## 现有业务
- 各方 caps 返回整数 version。open(items) 接整单，finish 全发，void 全退。get 返回未结 held、已发 shipped、已取消 released。履约还返回 parcels，包裹号对应实际商品数量，整单包裹号为 full。订单还返回 phase，未动 open、部分处理 partial、全发 done、全退 void、发退都有且结清 mixed。
- 仓库 restock(items) 增加可售库存，balance 返回 items。初始为零，开单立即占用，不足整笔 conflict。已发不回库，取消后可供其他订单使用。

## 合作方新版消息
- 上游将真实版本表 versions 随 split(items,versions) 发给每一方。仅 {"orders":2,"stock":2,"dispatch":2} 开通。旧版为 1。混部返回 unsupported，无副作用。整单与拆单操作不能混用。相同开单重试成功，改内容为 conflict。上游保证正常开单库存足够，不要求跨进程原子开单。
- 履约 ship(key,items) 发一个包裹，stop(key) 取消全部余量。按到达先后生效。仅可处理有效余量，无余量、超额发货均冲突。key 为单内唯一操作号，发货时也是包裹号。成功返回 event，例如 {"key":"p","kind":"ship","items":{"A":1}} 或 {"key":"z","kind":"stop","items":{"B":1}}。同操作重试返回原结果，改内容冲突。
- 履约 pending(target) 返回 events 数组，为 orders 或 stock 各自未确认的事件，顺序不限。ack(target,key) 确认，重试成功。
- 订单和仓库 apply(event) 各自依据事件里的确切数量核销或释放。相同事件只生效一次，重复仍成功，操作号改内容或数量超限均冲突。投递可能先后颠倒，未收到的明细仍计入 held。get 反映本端已收到的事实。
