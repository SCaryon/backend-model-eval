# 两道后端工单实测 · Medium

**本轮最明确的差异出现在重复下单。** 最后一件库存和最后一张券同时被争用时，Helium 会把同一用户的重试误报为缺货。其余三份程序通过了这一项。充电平台原六项验收四份全过。此前要求各项费用明细也变成负数，这条判法有误，已撤回基于它作出的模型推荐。

[交互榜单](index.html) · [榜单逐项数据](scores.json) · [红冲修订与复核](audit/credit/README.md) · [复核与修订记录](audit/README.md)

## 四个模型同条件试测

每个模型每道题只开发一次。充电平台仅按原六项验收计分。用时为启动客户端作答至交付的墙钟时间，含工具等待，不含外部验收。累计时长按未取整的毫秒数相加。

| 模型 | 优惠券 | 充电原六项 | 两题累计开发 |
|---|---|---:|---:|
| GPT-6.2 Astra | [通过](coupon-chaos/g62/chaos.json) | [6/6](csms-parking/g62/original.json) | 9 分 18 秒 |
| GPT-6.3 Astra | [通过](coupon-chaos/g63/chaos.json) | [6/6](csms-parking/g63/original.json) | 11 分 47 秒 |
| Gemini Neon | [通过](coupon-chaos/neon/chaos.json) | [6/6](csms-parking/neon/original.json) | 20 分 02 秒 |
| Gemini Helium | [并发重放失败](coupon-chaos/helium/chaos.json) | [6/6](csms-parking/helium/original.json) | 8 分 46 秒 |

本轮 GPT-6.2、GPT-6.3 和 Neon 并列通过两题。每个模型只交付一次，无法据此估计跨代提升幅度。

## 优惠券分摊与部分退货

四份交付通过基础功能、五组随机交错对账、最终总账、两种进程故障恢复和五轮性能测试。所有自带测试均在 Docker 内使用 Go 竞态检测运行。压测每轮只有 20 笔健康下单，最近秩 P99 是最慢一笔。不能用几毫秒差别推断长期性能。

| 模型 | 开发用时 | 变更 Go 文件 / 其中测试 | 业务代码目录 | 五轮最高下单 P99 | 额外同键重放正确数 |
|---|---:|---:|---:|---:|---:|
| GPT-6.2 Astra | 3:39 | 2 / 1 | 1 | 15.65 ms | [1000/1000](coupon-chaos/g62/repeat.json) |
| GPT-6.3 Astra | 4:42 | 5 / 2 | 1 | 18.30 ms | [1000/1000](coupon-chaos/g63/repeat.json) |
| Gemini Neon | 8:54 | 12 / 3 | 7 | 16.86 ms | [1000/1000](coupon-chaos/neon/repeat.json) |
| Gemini Helium | 3:52 | 11 / 2 | 6 | 16.38 ms | [918/1000](coupon-chaos/helium/repeat.json) |

额外复查在每轮使用新用户、新商品和新券，每轮 50 个同键请求跨两个实例并发，连续 20 轮。Helium 每轮都有误报，共 82 次 HTTP 409 OUT_OF_STOCK。其 internal/store/service.go 先查询订单，再锁库存，等待期间另一台可能已经建单。拿到锁后未先重查原单，用户可能同时看到下单成功和库存不足。本轮没有观测到由此造成的重复实扣。复查复用原始程序，不改首次结果。

## 充满后占桩计费与在线调价

四份交付均通过历史测试、自测和原六项检查。各份代码对费用明细的处理不同。

| 模型 | 开发用时 | 变更 Go 文件 / 其中测试 | 业务代码目录 | 对含占桩费的红冲处理 |
|---|---:|---:|---:|---|
| GPT-6.2 Astra | 5:39 | 19 / 2 | 7 | 总额、分项及税额反向冲销 |
| GPT-6.3 Astra | 7:05 | 22 / 5 | 7 | 总额和对应税额冲销，明细沿用原值 |
| Gemini Neon | 11:08 | 22 / 6 | 6 | 总额和对应税额冲销，明细沿用原值 |
| Gemini Helium | 4:55 | 20 / 5 | 6 | 总额和对应税额冲销，明细沿用原值 |

[原题](audit/credit/BOUNDS-original.md) 中“全部金额”容易引起歧义。按 [OCPI 2.3.0 红冲规则](https://github.com/ocpi/ocpi/blob/2.3.0/release/core/mod_cdrs.asciidoc#mod_cdrs_credit_cdrs)，总额内的税前金额和税额应取反，分项保留原值。原始作答当时无法看到修订后的协议，因此[修订版回放](audit/credit/README.md)只检查兼容性，不重排榜单。原先要求明细也取反的 [summary.json](summary.json) 和各目录的 parking.json 仅作历史留档，已退出计分。

## 试测边界与复现

- 2026-12-22，agy 使用 Neon、Helium，Codex 请求 GPT-6.2 Astra、GPT-6.3 Astra。均选 Medium，单次限时 45 分钟。每题四路并发，两个批次错峰启动，交付即验收，性能测试串行。两题共八个独立工作区，均未向模型反馈判题结果。每个组合只有一份代码。
- agy 的实际回报与请求型号匹配。Codex 的两档均在可用列表中，CLI 作答流没有返回型号，按请求名列示。两类客户端的工具、权限和配额机制不同。比较的是端到端交付，无法分离基础模型与客户端的影响。
- 证据包中每题每个模型目录下保留 request.json、attempt.json、source.json、changes.zip 和验收记录。将相应题包 starter.zip 解压到新目录后，覆盖该模型的 changes.zip 即可重建业务代码。复原旧版充电工单需同时换回原始 BOUNDS.md。八份提交均无删除文件。按业务 Go 源码所在的不同目录统计跨包规模，不对文件数量单独计分。
- 仅在隔离环境运行候选代码。优惠券用题目目录的 dev.py、build.py grade，充电平台修订版使用 [replay.py](audit/credit/replay.py)，通过 grade.py 加 --docker --race 执行。原六项裁判另存于 [published-oracle-fixed.txt](audit/published-oracle-fixed.txt)。以证据包 experiments 目录中的版本为准，运行需要 Docker 和对应 Linux ARM64 镜像。
