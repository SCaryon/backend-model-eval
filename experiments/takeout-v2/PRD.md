# 外卖交易与履约

所有订单、用户和上下游均为本地模拟。请求为 JSON，字段名不区分大小写，允许额外字段。下单、查询、初始化、确认、拒绝与取消成功返回 200。支付和退款受理或重放成功允许 200 或 202，业务冲突为 409。错误包含 code、request_id，回显 X-Request-ID。日志和错误不得包含地址、凭据或内部堆栈。每个实例均接受完整流量。

## 菜单与下单

- 管理端 PUT /admin/skus/{sku} 一次性初始化 price（分）与 stock。GET /skus/{sku} 返回 stock，热点查询使用 Redis，停止写入后 1 秒内收敛。下单一律按真实可售数量裁决。
- POST /orders 请求带 X-User、Idempotency-Key，正文含 merchant 与 items 数组，元素为 sku 和 qty。标识由英数字组成，正整数数量，单品价格与合计金额在 32 位正整数范围内。订单 ID 为用户与请求键以点连接。多菜品要么全部占用要么全部拒绝。任一不足返回 OUT_OF_STOCK。同用户同键同内容重放返回原单，菜品顺序不影响内容，异参冲突。GET /orders/{id} 查询本人的单据，返回 id、state、amount、paid、refunded。paid 为是否实扣过，refunded 为已落实退款总额。订单状态 open、paid、confirmed、closed、rejected。
- 买家查询、支付、取消、退款必须校验 X-User，确认或拒单校验 X-Merchant。缺身份 401，非归属 403。平台回调和管理接口在本地视为可信。

## 支付与履约

订单动作均为 POST /orders/{id}/动作，无参数时传空对象。pay 重试不得二次扣款。钱包返回 202 时，pay 须及时返回 200 或 202，不得阻塞等待确认。支付未确认前仍属未付，允许 cancel。cancel 只对未付订单生效，可重复。仅未确认支付成功的订单（open）到期自动关闭，库存只还一次。平台 POST /payment-events 携带 order_id 表示之前发起的支付已经成功，可能延迟或重复。关闭后确认实扣须自动全退，订单不得复活或通知发货。成功通知只针对未关闭订单。

confirm 接单，reject 拒单，二者互斥，仅作用于已支付待处理订单。拒单不返库，自动退还尚未安排的余额。refunds 请求头带 X-User、Idempotency-Key，JSON 正文含 cents，每单独立，多笔退款可并发。相同退款键同金额只办一次，异参冲突。已受理但未确认的退款也占用可退余额。超额返回 REFUND_EXCEEDED，禁止向钱包请求超额退款。

## 本地依赖

钱包 POST /wallet/debits、/wallet/refunds，商家 POST /merchants/{merchant}/events。请求含 order_id、merchant、kind、event_key、cents。kind 为 debit、refund 或商家事件 paid、refunded、rejected。每笔实扣、每笔退款和每个业务事件都需稳定、互不冲突的事件标识。下游仅按 event_key 去重。200 表示已处理，钱包 202 表示尚未确认，可用相同请求重试。断连或超时可能已生效。商家可能临时返回 503 或 429，恢复后必须收齐且同一事件不得重复生效。首次正常支付、每笔完成退款及拒单各产生一次对应通知。拒单自动退款也须单独发送一次 refunded 通知，同时保留一次 rejected 通知。关闭后自动退款不发支付成功通知。
