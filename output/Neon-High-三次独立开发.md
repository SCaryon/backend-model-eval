# Neon High · 三次独立开发外卖服务

**新两份均一次验收全过，三份合计 2/3 全过。** 第一次的并发缺陷真实存在，后两次独立开发均避免了同一个错误。三份样本不足以估计稳定成功率或模型排名。

| 交付 | 开发耗时 | 首次验收 | 同键下单误报缺货 | 性能 | 五轮最高下单 P99 |
|---|---:|---|---:|---:|---:|
| 1 | 17 分 41 秒 | 并发重复下单失败 | 76/1,000 | 5/5 | 17.85 ms |
| 2 | 17 分 53 秒 | 全过 | 0/1,000 | 5/5 | 18.99 ms |
| 3 | 17 分 13 秒 | 全过 | 0/1,000 | 5/5 | 17.73 ms |

三份均使用 gemini-4-neon-high，每份独立会话、相同提示及题包、45 分钟上限。第一份在原四路批次完成，新增两份并发执行，无上次交付、失败信息或修复提示。性能验收串行。每份额外用原程序在两个实例上做 20 轮并发重放，每轮新设一份库存，同一用户同一请求发 50 次。重复请求不计作独立开发。

第一份在锁库存前查询订单，第二个请求可能在等锁时错过订单创建，随后误报缺货。第二份 internal/store/pgstore.go 第 217 行和第三份 internal/store/store.go 第 210 行均在查询前按订单号获得 PostgreSQL 事务锁。两份新增交付也均通过自带测试和两次基础功能、故障接管复查。

[首次交付](../experiments/takeout-v2/high/neon/) · [首次压力复查](../experiments/takeout-v2/neon-repeat/high/neon1/stress.json) · [第二份交付与验收](../experiments/takeout-v2/neon-repeat/high/neon2/) · [第三份交付与验收](../experiments/takeout-v2/neon-repeat/high/neon3/) · [复测计划](../experiments/takeout-v2/neon-repeat/high/plan.json)

每份 submission.zip 为新增文件，可解压到独立的 [starter.zip](../experiments/takeout-v2/starter.zip) 副本。stress.json 记录额外复查，basic、late、takeover、performance 为首次验收。仅在隔离环境中运行候选代码。
