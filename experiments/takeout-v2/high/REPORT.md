# 外卖交易与履约 · Gemini Medium 与 High 对照

**首次验收全过的交付从 0/4 增至 3/4。** Helium、Hydrogen 和 Carbon 的 High 版本都通过了首次验收和两次重点复查。Neon 仍会对同一笔订单返回互相矛盾的结果。

如果下次要做同类双实例交易服务，建议先试 **Helium High**。本次它以 7 分 10 秒完成交付，是三份全过方案里最快的。涉及库存和支付，仍要保留跨实例并发测试。

## 每个模型独立开发一次

表中用时从启动到模型完成，含工具等待，不含外部验收。每份交付使用全新工作区，High 看不到 Medium 的代码和失败原因。点击时长可查看对应交付记录。

| Gemini | Medium | High | 首次验收变化 | High 五轮最高下单 P99 |
|---|---:|---:|---|---:|
| Helium | [5 分 13 秒](../medium/helium/delivery.json) | [7 分 10 秒](helium/delivery.json) | 重复下单失败 → 全过 | 17.49 ms |
| Hydrogen | [4 分 13 秒](../medium/hydrogen/delivery.json) | [10 分 22 秒](hydrogen/delivery.json) | 退款接管超时 → 全过 | 15.18 ms |
| Carbon | [32 分 36 秒](../medium/carbon/delivery.json) | [37 分 31 秒](carbon/delivery.json) | 重复下单失败 → 全过 | 17.62 ms |
| Neon | [11 分 25 秒](../medium/neon/delivery.json) | [17 分 41 秒](neon/delivery.json) | 两次都在重复下单失败 | 17.85 ms |

八份交付均编译成功，自带测试在竞态检测下通过，迟到支付和五轮性能均通过。每轮只有 20 笔健康下单，P99 等于最慢一笔。四路并发，四份开发耗时相加增加约 36%，客户端报告的 total_tokens 合计增加约 51%，这两项分别表示累计等待时间和客户端用量，不能直接换算成账单。

## 关键问题复查

首次加两次复查共三轮。每次用相同二进制和空库，只额外记录重复下单的逐条响应。复查不改变首次成绩。表中每格为 Medium → High 的合格轮数。

| 模型 | 50 个请求重复下单 | 实例退出后通知接管 | 实例暂停后退款接管 |
|---|---:|---:|---:|
| Helium | 0/3 → 3/3 | 3/3 → 3/3 | 3/3 → 3/3 |
| Hydrogen | 3/3 → 3/3 | 1/3 → 3/3 | 0/3 → 3/3 |
| Carbon | 0/3 → 3/3 | 3/3 → 3/3 | 3/3 → 3/3 |
| Neon | 1/3 → 0/3 | 3/3 → 3/3 | 3/3 → 3/3 |

- **重复下单**。最后一份库存被本人订单占用后，重复请求应返回同一张订单。[Helium](helium/submission.zip) 和 [Carbon](carbon/submission.zip) 的 High 实现在查询前用 PostgreSQL 事务锁按订单号排队。[Neon](neon/submission.zip) 在锁库存前查询订单，等拿到库存锁时可能已被同一请求的另一份副本扣完。[第一次复查](neon/diagnostic-basic0.json) 有 3/50 误报缺货，[第二次](neon/diagnostic-basic1.json) 为 2/50。复查样本不足以判断 Neon 变差。
- **故障接管**。[Hydrogen](hydrogen/submission.zip) 的任务租约由 5 秒变为 3 秒，为轮询和通知留出时间。退款接管用时分别为 [3.093 秒](hydrogen/takeover.json)、[3.023 秒](hydrogen/diagnostic-takeover0.json)、[3.109 秒](hydrogen/diagnostic-takeover1.json)，都在 5 秒内完成。Medium 超时后最终只退款一次。

## 结论范围和复现

每模型每档只有一次独立开发，三次验收复用同一份代码。两档按先 Medium 后 High 的顺序运行。不能把这道题的 75 个百分点差值当成模型整体能力增幅，也无法分离随机性与思考强度的作用。

[Medium 计划](../medium/plan.json) · [High 计划](plan.json) · [上轮报告](../medium/REPORT.md) · [题目](../TASK.md) · [业务规则](../PRD.md) · [环境](../BOUNDS.md) · [验收说明](../README.md)

两轮均使用 agy 1.6.1，各四路并发，单次 45 分钟。题包、验收程序和沙箱策略摘要一致。每个会话均声明禁用记忆、历史答案、外部搜索和其他助手。只对答题沙箱应用设置，客户端模型身份均匹配，记录未触发越界告警。功能验收随交付启动，性能验收串行执行。每个模型目录下的 submission.zip 为新增代码，覆盖到 starter.zip 的独立解压副本后按验收说明运行。basic、late、takeover、performance 为首次结果，diagnostic 为补充记录。
