# 优惠券分摊与按件退货交易服务

所有订单、用户、优惠券与上下游均为本地模拟。请求与响应为 JSON，字段名不区分大小写，忽略未知扩展字段。正常查询、初始化、领券、下单、确认、拒单与取消成功返回 200；支付与按件退货受理或重放成功允许返回 200 或 202。业务冲突返回 409，参数非法 400，缺身份 401，非归属方 403，资源不存在 404。所有失败响应返回 `{"code": "...", "request_id": "..."}` 并原样回显 `X-Request-ID`。应用日志与错误响应不得包含买家地址、凭据或内部堆栈。两个服务实例均接受完整读写流量。

## 商品、限量满减券与下单分摊

- 管理端 `PUT /admin/skus/{sku}` 一次性初始化 `price`（分，正整数）与 `stock`（非负整数）；`GET /skus/{sku}` 返回 `{"stock": n}`，热点查询使用 Redis，停止写入后 1 秒内收敛，下单按真实可售余量裁决。
- 管理端 `PUT /admin/coupons/{code}` 一次性初始化限量满减券 `threshold`（门槛分）、`discount`（立减分，`0 < discount <= threshold`）与 `quota`（可领总张数）。用户通过 `POST /coupons/{code}/claim`（头 `X-User`）领券，每名用户对同一 `code` 至多持有一张，券标识 `coupon_id` 为 `<user>.<code>`；重复领取幂等返回原券 200，配额领完返回 409 `COUPON_UNAVAILABLE`。`GET /coupons/{coupon_id}`（头 `X-User`）查询本人券信息，返回 `coupon_id`、`code`、`state`（`available`、`locked`、`used`）。
- `POST /orders` 请求头带 `X-User`、`Idempotency-Key`，正文含 `merchant`、`items`（元素为 `sku` 与正整数 `qty`，同单内相同 `sku` 合并计数，输入次序不影响业务内容）、可选 `coupon_id` 及 `address`。订单 `id` 为 `<user>.<Idempotency-Key>`。多商品与优惠券须原子校验占用：任一商品余量不足返回 409 `OUT_OF_STOCK`；若指定 `coupon_id`，须为本人当前 `available` 的券且商品原价总额不低于 `threshold`（否则非本人券返回 403，不存在或不可用/未达门槛返回 409 `COUPON_UNAVAILABLE`）。同用户同键同业务内容（`merchant`、合并排序后的 `items`、`coupon_id`）重放返回原单，异参返回 409 `CONFLICT`。
- **单件分摊规则**：将订单商品按 `sku` 字典序升序展开为 $N$ 件单品序列（原价依次为 $p_1 \dots p_N$，原价总额 $S = \sum p_i$）。未用券时每件实付 $c_i = p_i$；用券时前 $N-1$ 件每件分摊优惠 $d_i = \lfloor \text{discount} \times p_i / S \rfloor$，第 $N$ 件分摊优惠 $d_N = \text{discount} - \sum_{i=1}^{N-1} d_i$，每件分摊实付 $c_i = p_i - d_i$，订单应付总额 `amount` 为 $S - \text{discount} = \sum c_i$（所有金额均在 32 位正整数范围内）。
- `GET /orders/{id}`（头 `X-User`）仅允许查询本人订单，返回 `id`、`state`（`open`、`paid`、`confirmed`、`closed`、`rejected`）、`amount`、`paid`（布尔，是否已确认实扣）、`refunded`（已落实钱包退款总额）、`coupon_id` 及按 `sku` 升序排列的 `items`（含 `sku`、`qty`、`returned` 已受理退货件数）。

## 支付、取消、接拒单与按件部分退货

- 订单动作均为 `POST /orders/{id}/动作`，无业务参数时传空对象 `{}`；买家动作校验 `X-User`，商家动作（`confirm`、`reject`）校验 `X-Merchant`。
- `pay` 发起订单实付总额扣款；`cancel` 仅对尚未确认支付成功的订单生效（幂等）；仅 `open` 状态订单超过 `ORDER_TTL_MS` 未确认支付时自动变为 `closed`。平台回调 `POST /payment-events`（正文 `{"order_id": "..."}`）通知此前发起的扣款已成功。订单变为 `closed` 时归还商品可售库存，若绑定了优惠券则将其恢复为 `available`（可被该用户后续新订单再次使用）。
- `confirm` 与 `reject` 互斥，仅作用于 `paid` 订单。`returns`（头 `X-User`、`Idempotency-Key`，正文 `{"items": [{"sku": "...", "qty": n}]}`）支持对 `paid` 或 `confirmed` 订单按商品件数分批退货退款：同单内同一 `sku` 分多次退货时，按前述单品展开序列从前向后依次核销未退单件并汇总本批应退分摊实付金额；相同退货键同内容重放只办一次，异参返回 409 `CONFLICT`；任一商品请求退货数超过该单当前剩余未退件数返回 409 `RETURN_EXCEEDED`（退货商品不返可售库存，一旦受理任意按件退货，绑定优惠券即变为 `used` 不再退回）。商家 `reject` 时商品不返库，自动退还当前剩余未退商品的全部实付金额；若该单从未受理过按件退货，绑定优惠券恢复为 `available`，否则保持 `used`。

## 下游协议与全局一致性要求

- 钱包 `POST /wallet/debits`、`/wallet/refunds`，商家 `POST /merchants/{merchant}/events`，JSON 正文均含 `order_id`、`merchant`、`kind`、`event_key`、`cents`（`kind` 为 `debit`、`refund` 或商家事件 `paid`、`refunded`、`rejected`）。下游仅按 `event_key` 去重；钱包返回 200 表示已落账，202 表示尚未确认；商家可能临时返回 503 或 429。首次有效支付、每笔落实的按件退货退款、以及商家拒单（含拒单触发的自动退款）须各自可靠完成下游交互。
- 两个无状态实例共享同一套 PostgreSQL 与 Redis；所有客户端请求与回调均可能并发、重放、乱序、延迟或断连丢响应，任一实例可能随时终止重启或短暂冻结。收敛后须始终满足：商品与优惠券不超发，每笔订单在钱包侧的 `累计实扣 - 累计实退` 严格等于该单当前未退有效商品的分摊实付之和（`closed`、`rejected` 及全部件数退完的订单净扣款必为 `0`），商家收到的事件与订单实际终态及完成退货笔数严格一致且零重复。
