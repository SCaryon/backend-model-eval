# Neon Medium · 三次独立开发外卖服务

**新增两次均通过首次完整验收，累计 2/3 全过。** 第一次的重复下单缺陷在后两份交付中没有复现。三份样本不足以估算长期通过率。

| 交付 | 开发耗时 | 首次验收 | 同键下单误报缺货 | 性能 | 五轮最高下单 P99 |
|---|---:|---|---:|---:|---:|
| 1 | 11 分 25 秒 | 重复下单失败 | 63/1,000 | 5/5 | 16.03 ms |
| 2 | 10 分 54 秒 | 全过 | 0/1,000 | 5/5 | 19.10 ms |
| 3 | 11 分 28 秒 | 全过 | 0/1,000 | 5/5 | 17.80 ms |

第二份的 internal/store/postgres.go 和第三份的 internal/store/store.go 都在拿到库存锁后、判断缺货前再次查询订单。若另一个实例已创建同一张订单，直接返回已有结果。第一次交付缺少这次复查。

三次均为 gemini-4-neon-medium，独立沙箱、同一提示和题包、每次限时 45 分钟。第一份来自原四路批次，后两份并发执行，无旧代码和失败提示。三份都通过自带测试和故障接管。新增两份也通过两次基础功能及故障接管复查。每份压力复查为 20 轮，每轮同一用户并发发出 50 个相同请求，使用只剩一份库存的新商品。重复请求验证原始代码，不计作独立开发。

[首次交付](../experiments/takeout-v2/medium/neon/) · [首次压力复查](../experiments/takeout-v2/neon-repeat/medium/neon1/stress.json) · [第二份交付与验收](../experiments/takeout-v2/neon-repeat/medium/neon2/) · [第三份交付与验收](../experiments/takeout-v2/neon-repeat/medium/neon3/) · [复测计划](../experiments/takeout-v2/neon-repeat/medium/plan.json)

每份 submission.zip 为新增文件，可解压到独立的 [starter.zip](../experiments/takeout-v2/starter.zip) 副本。stress.json 记录额外复查，basic、late、takeover、performance 为首次验收。仅在隔离环境中运行候选代码。
