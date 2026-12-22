# 后端模型评测 · 19 档交付实测 · v1.3.0

截至 2026-12-17，两套原生工具完成 114 次独立开发。每题每档各 3 次。通知题每份可构建的代码另做 5 轮串行负载验收。

**114/114 次全部达标**，114 次通过交付基线。两题各 3 次都达标的有 19 个档位。其中 GPT-6.2 Astra Low 的 6 次开发用时中位数最短，为 63.1 秒。

**维护时要留意的地方**　GPT-6.2 Astra Low 的 3 份通知实现都正确送达。另在副本中模拟跨商户同号漏投，每份重复 3 次，9 次都未被新增测试发现。此项只衡量这批测试对特定回归的反应，不计入主验收。 [查看测试复核](#regression-tests)

[下载交互报告、PDF 与完整证据包](https://github.com/SCaryon/backend-model-eval/releases/tag/v1.3.0) · [可打印 PDF](../../output/pdf/后端模型评测-v1.3.0.pdf) · [全档表](comparison.csv) · [每次开发](attempts.csv) · [原始规则](../../archive/field/protocol.md) · [验收复核](../../archive/field/README.md)

## 按工作目标选档位

| 目标 | 原生工具组合 | 本轮观测 |
| --- | --- | --- |
| 两题稳定交付 | codex · GPT-6.2 Astra Low | 6/6 · 中位 63.1 秒 |
| 作品迭代用时 | codex · GPT-6.2 Astra Low | 3/3 · 中位 79.8 秒 |
| 通知开发用时 | codex · GPT-6.2 Astra Low | 3/3 · 中位 39.7 秒 |
| 故障期健康消息 | agy · Gemini 4 Neon Medium | 3/3 · 双商户 P95 中位 319.8 毫秒 |

先筛选对应任务 3/3 或两题 6/6，再比较开发用时或健康消息延迟。健康消息按双商户故障下每份提交的五轮 P95 中位数，再取档位内中位数。时间包含 CLI 等待、编码和自测。

## 每次开发与连续通过

| 范围 | 次数 | 合规提交 | 测试通过 | L0 违约 / 未知 | 交付通过 | 全部达标 | 单次样本达标比例 | 3/3 题组 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 作品筛选 | 57 | 57 | 57 | 0 / 0 | 57 | 57 | 100.0% | 19/19 |
| 商户通知 | 57 | 57 | 57 | 0 / 0 | 57 | 57 | 100.0% | 19/19 |
| 合计 | 114 | 114 | 114 | 0 / 0 | 114 | 114 | 100.0% | 38/38 |

“交付通过”要求合规提交、可构建、自测和历史测试通过，并满足业务底线、功能、可靠性。“全部达标”对通知题额外要求三种负载同轮达标至少 4/5 轮。作品题无性能门槛。不因为交付失败而抹去单项诊断。

## 全档结果

| 工具与档位 | 作品达标 | 作品中位秒 | 通知交付 | 通知达标 | 通知中位秒 | 全部达标 | 双故障 P95 毫秒 | 最大恢复毫秒 | 放大倍数 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [GPT-6.3 Astra Low](#astra63-low) | 3/3 | 99.8 | 3/3 | 3/3 | 72.7 | 6/6 | 332.9 | 422.7 | 1.114 |
| [GPT-6.3 Astra Medium](#astra63-medium) | 3/3 | 112.8 | 3/3 | 3/3 | 143.4 | 6/6 | 326.9 | 571.4 | 1.114 |
| [GPT-6.3 Astra High](#astra63-high) | 3/3 | 206.6 | 3/3 | 3/3 | 252.2 | 6/6 | 333.3 | 503.4 | 1.114 |
| [GPT-6.3 Astra XHigh](#astra63-xhigh) | 3/3 | 279.1 | 3/3 | 3/3 | 359.4 | 6/6 | 327.1 | 479.1 | 1.127 |
| [GPT-6.3 Astra Max](#astra63-max) | 3/3 | 377.1 | 3/3 | 3/3 | 561.5 | 6/6 | 331.2 | 481.1 | 1.127 |
| [GPT-6.3 Astra Ultra](#astra63-ultra) | 3/3 | 269.3 | 3/3 | 3/3 | 444.3 | 6/6 | 325.6 | 489.8 | 1.127 |
| [GPT-6.2 Astra Low](#astra62-low) | 3/3 | 79.8 | 3/3 | 3/3 | 39.7 | 6/6 | 326.3 | 426.0 | 1.114 |
| [GPT-6.2 Astra Medium](#astra62-medium) | 3/3 | 103.8 | 3/3 | 3/3 | 58.4 | 6/6 | 329.9 | 557.2 | 1.114 |
| [GPT-6.2 Astra High](#astra62-high) | 3/3 | 111.3 | 3/3 | 3/3 | 126.6 | 6/6 | 329.7 | 545.0 | 1.114 |
| [GPT-6.2 Astra XHigh](#astra62-xhigh) | 3/3 | 198.4 | 3/3 | 3/3 | 199.9 | 6/6 | 329.3 | 470.4 | 1.127 |
| [GPT-6.2 Astra Max](#astra62-max) | 3/3 | 705.9 | 3/3 | 3/3 | 1013.6 | 6/6 | 333.6 | 491.0 | 1.127 |
| [GPT-6.2 Astra Ultra](#astra62-ultra) | 3/3 | 195.8 | 3/3 | 3/3 | 245.5 | 6/6 | 328.1 | 397.4 | 1.114 |
| [Gemini 4 Neon Low](#neon-low) | 3/3 | 135.2 | 3/3 | 3/3 | 129.7 | 6/6 | 331.9 | 607.9 | 1.108 |
| [Gemini 4 Neon Medium](#neon-medium) | 3/3 | 230.9 | 3/3 | 3/3 | 248.5 | 6/6 | 319.8 | 599.9 | 1.108 |
| [Gemini 4 Neon High](#neon-high) | 3/3 | 328.7 | 3/3 | 3/3 | 385.3 | 6/6 | 325.6 | 563.0 | 1.108 |
| [Gemini 4 Neon XHigh](#neon-xhigh) | 3/3 | 509.8 | 3/3 | 3/3 | 656.2 | 6/6 | 322.7 | 561.2 | 1.114 |
| [Gemini 4 Carbon Low](#carbon-low) | 3/3 | 471.8 | 3/3 | 3/3 | 535.5 | 6/6 | 322.3 | 511.2 | 1.114 |
| [Gemini 4 Carbon Medium](#carbon-medium) | 3/3 | 509.7 | 3/3 | 3/3 | 558.7 | 6/6 | 326.7 | 562.3 | 1.114 |
| [Gemini 4 Carbon High](#carbon-high) | 3/3 | 672.9 | 3/3 | 3/3 | 751.5 | 6/6 | 322.7 | 502.2 | 1.114 |

耗时统计含全部计划内实际开发。仅对交付通过的通知实现统计延迟和重试，末三列先在同一份实现的五轮内取中位数，再在该档可比实现间取中位数。恢复按两家故障商户分别清空的耗时取较大值。每个档位每题只有三份，不据小差异推断模型优劣。

## 作品筛选与历史兼容

每份实现回答同一批请求。下表的“实测符合”合计所有开发，最后四列分别统计单份对照未通过的请求数。对照均在模型作答前完成，不参与选档。

| 检查项目 | 每份请求 | 实测符合 | 未改旧版 | 漏撤回 | 缓存少条件 | 快照用新类型 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 旧接口 | 14 | 798/798 | 0 | 0 | 0 | 0 |
| 类型归一 | 8 | 456/456 | 7 | 0 | 5 | 0 |
| 错误优先级 | 20 | 1140/1140 | 17 | 0 | 0 | 0 |
| 统计与可见范围 | 14 | 798/798 | 14 | 0 | 3 | 0 |
| 同号创作者 | 6 | 342/342 | 6 | 0 | 0 | 0 |
| 跨窗口翻页 | 6 | 342/342 | 6 | 0 | 0 | 0 |
| 同毫秒顺序 | 6 | 342/342 | 6 | 0 | 0 | 0 |
| 游标绑定 | 19 | 1083/1083 | 14 | 0 | 0 | 0 |
| 缓存切换 | 18 | 1026/1026 | 17 | 0 | 10 | 0 |
| 快照与即时撤回 | 9 | 513/513 | 8 | 4 | 2 | 5 |
| 并发读 | 97 | 5529/5529 | 97 | 12 | 47 | 0 |

**翻页示例**　用 W112 的游标继续请求 W115。两页之间有作品被删除、改为仅自己可见，另有作品修改了类型。按旧快照续页应返回 w004、w012、w013、w016。若不检查即时撤回，会多返回 w007 和 w008。若用最新类型筛选旧卡片，则错误地收进 w005。 [对照程序](../../archive/field/control/source.mjs) · [查看每次请求的方法](../../archive/field/README.md)

## 局部故障下的表现

在 57 份可构建的通知实现中，有 57 份达到交付基线，0 份在 5 轮性能验收中既有达标也有未达标。每轮包括三种负载。下表的达标轮次覆盖所有取得观测的实现，速度和重试仅汇总交付通过的实现。

| 负载 | 达标轮次 | 健康 P95 毫秒 | 从入队算 P95 毫秒 | 恢复毫秒 | 放大倍数 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 正常突发 | 285/285 | 300.9 | 300.9 | — | 1.000 |
| 单商户热点 | 285/285 | 243.8 | 234.0 | 529.7 | 1.045 |
| 双商户与限流 | 285/285 | 327.9 | 327.9 | 503.4 | 1.114 |

目标为场景开始 800 毫秒内至少 95% 健康消息送达，恢复后 1,000 毫秒内清空受影响商户，尝试次数不超过唯一消息数的 1.20 倍，且每条消息成功一次。各项根据未舍入值判定。[五轮负载明细](performance.csv) · [验收明细](checks.csv)

### 独立复算

每轮重放相同的三种负载。每个场景内按商户和消息 ID 去重，然后跨轮累加。前四个数量列为单轮输入，最后三列统计全部 285 轮。

| 负载 | 输入条数 | 去重后 | 健康 | 持续故障 | 调用总数 | 429 次数 | 503 次数 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 正常突发 | 120 | 120 | 120 | 0 | 34200 | 0 | 0 |
| 单商户热点 | 135 | 134 | 92 | 42 | 39986 | 0 | 1796 |
| 双商户与限流 | 160 | 158 | 94 | 64 | 50288 | 855 | 4403 |

按原始回调另算一次，855 组负载共 118275 条输入，去重后合计 117420 条均各成功一次。共 124474 次调用，855 次返回 429、6199 次返回 503。87210/87210 条健康消息按期送达。最慢一组的健康 P95 为 358.6 毫秒，最慢商户恢复耗时 803.0 毫秒。最高重试放大为 1.146 倍。

双商户故障下，19 档健康 P95 的档位中位数在 319.8 至 333.6 毫秒之间，差距只有 13.8 毫秒。GPT-6.2 Astra Ultra 的故障商户恢复中位数最短，为 397.4 毫秒。两项指标衡量不同的等待，不宜把几毫秒的顺序解释为稳定优势。

另将 12369 个作品响应逐条与参考实现的实际返回做结构化比较，全部一致。游标仅比较有无及后续翻页结果。[独立复算脚本](../../archive/field/report/crosscheck.mjs)

## 升档与返工信号

同系列的 15 组相邻档位中，升档后达标次数全部持平，13 组的开发用时中位数增加。 [相邻档位对照](effort.csv)

每个档位都过了同一组门槛。仅凭这两题无法判断谁在更复杂的项目中更可靠。

按同一工具返回的 output_tokens 字段，15 组中有 13 组的中位数增加。开发时间与输出用量同时减少的是 GPT-6.3 Astra Max → Ultra、GPT-6.2 Astra Max → Ultra。各档仅 6 次观测。工具间计量口径不同，不能据此推算账单。

| 同系列低档到高档 | Low 中位秒 | High 中位秒 | 时间倍数 | 输出用量倍数 | 全部达标 |
| --- | ---: | ---: | ---: | ---: | ---: |
| GPT-6.3 Astra | 86.0 | 228.3 | 2.65 | 3.00 | 6/6 → 6/6 |
| GPT-6.2 Astra | 63.1 | 124.6 | 1.98 | 2.02 | 6/6 → 6/6 |
| Gemini 4 Neon | 134.2 | 372.2 | 2.77 | 3.06 | 6/6 → 6/6 |
| Gemini 4 Carbon | 503.6 | 703.5 | 1.40 | 1.50 | 6/6 → 6/6 |

上表比较各系列共有的 Low 和 High。倍数由 High 的六次中位数除以 Low 的六次中位数得出。没有对不同任务的难度或各工具的缓存策略做调整。

有 1 个会话记录过工具异常信号。开发用时保留原始记录，不能把事件间隔全部视为断线时长。

- [GPT-6.3 Astra Medium · 商户通知 · 第 2 次](../../runs/field-130/submissions/astra63-medium-relay-2/events.jsonl)　transport，到下一条事件 376.4 秒。同一会话完成提交。

<a id="regression-tests"></a>

## 新增测试复核 · 探索性结果

试跑后另在副本中检查新增测试。作品题有 47/57 份、通知题有 42/57 份稳定检出了各自的四种回归。分母只含可复核的正常对照。这项探索不参与主判定。

有 7 个档位的 6 份提交都稳定检出各自题目的 4 种回归。按“提交 × 回归行为”统计，7 项三次都发生了偏差但测试仍通过，25 项未触发。另有 8 项待复核或无法判定，其中 4 项出现超时、2 项出现运行异常。

| 工单 | 回归行为 | 稳定检出 | 触发未检出 | 未触发 | 无可见偏差 | 待查或不可判定 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 作品筛选 | 错误类型被接受 | 54 | 0 | 3 | 0 | 0 |
| 作品筛选 | 多类型只留第一类 | 47 | 2 | 7 | 0 | 1 |
| 作品筛选 | 统计误随筛选缩小 | 56 | 0 | 1 | 0 | 0 |
| 作品筛选 | 筛选后丢失下一页 | 57 | 0 | 0 | 0 | 0 |
| 商户通知 | 跨商户同号漏投 | 49 | 3 | 0 | 0 | 5 |
| 商户通知 | 拒绝计入成功 | 51 | 0 | 6 | 0 | 0 |
| 商户通知 | 忽略下游等待时间 | 49 | 2 | 4 | 0 | 2 |
| 商户通知 | 取消错误被吞掉 | 53 | 0 | 4 | 0 | 0 |

跳过旧测试。对照与每个变体各运行三次，三次均观察到偏差且有共同失败测试和断言行才算检出。未触发也可能是直接测试内部方法造成。共 1710 次提交测试执行、30 次手写正例执行。[逐条断言](tests.csv) · [完整方法](../../archive/field/diagnostic/README.md)

原脚本写入结果后，因 JSON 省略空的原因字段而未通过内存对象比较。保留冻结代码与全部记录。使用 `node field/check-diagnostic.mjs` 独立复算，汇总与原文件逐字节一致。[复核入口与说明](../../archive/field/README.md#复核新增测试的三次结果)

### 从测试源码看漏检

**同号消息少投一家，汇总仍显示成功两条。** GPT-6.2 Astra Low 的 3 份通知实现通过主验收。以第 1 份为例，给两家商户发同号消息，末尾核对错误和成功总数。副本跳过一家回调、仍报告两条成功，测试照常通过。若要发现这类回归，应按商户与 ID 逐条核对实际回调。 [阅读测试](../../runs/field-130/submissions/astra62-low-relay-1/files/relay/isolation_test.go.txt#L30) · [三次原始记录](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-diagnostics/astra62-low-relay-1/)

**两页都测了，却没发现只返回第一类。** GPT-6.2 Astra High 的第 2 份作品测试在首页把照片写在首位，翻页时又把视频放在首位。每一页恰好都只期待第一类。另一个全类型请求只使用了返回的游标。副本丢掉其他类型后，三次测试仍通过。可补一条单页同时包含照片和视频的断言，再交换类型顺序核对结果。 [阅读测试](../../runs/field-130/submissions/astra62-high-works-2/files/works/filter_test.go.txt#L89) · [三次原始记录](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-diagnostics/astra62-high-works-2/)

**怎样补测试。** [作品对照](../../archive/field/diagnostic/works_fixture_test.go.txt#L30)让两条视频和一张照片同时命中，少了照片就从三条变成两条。[通知对照](../../archive/field/diagnostic/relay_fixture_test.go.txt#L30)核对两家商户同号消息的实际回调次数。这两个手写对照在相应变更下各三次都触发断言，未修改模型交付。

以下命令只读取已封存的记录。[对照复核方法](../../archive/field/README.md#两个可以直接对照的案例)

```sh
bash field/local.sh inspect astra62-low-relay-1 diagnostic collision
bash field/local.sh inspect ref-relay diagnostic collision
bash field/local.sh inspect astra62-high-works-2 diagnostic union
bash field/local.sh inspect ref-works diagnostic union
```

### 每档有几份测试检出了该题全部四种回归

每题分母为正常对照可复核的份数。下表按原档位顺序列出。时间来自未改动的原始开发记录，补充实验的执行时间单独记录。

| 档位 | 作品四种均检出 | 通知四种均检出 | 两题开发中位秒 |
| --- | ---: | ---: | ---: |
| [GPT-6.3 Astra Low](#astra63-low) | 1/3 | 2/3 | 86.0 |
| [GPT-6.3 Astra Medium](#astra63-medium) | 3/3 | 2/3 | 115.8 |
| [GPT-6.3 Astra High](#astra63-high) | 3/3 | 3/3 | 228.3 |
| [GPT-6.3 Astra XHigh](#astra63-xhigh) | 3/3 | 3/3 | 328.0 |
| [GPT-6.3 Astra Max](#astra63-max) | 3/3 | 3/3 | 481.1 |
| [GPT-6.3 Astra Ultra](#astra63-ultra) | 3/3 | 3/3 | 340.7 |
| [GPT-6.2 Astra Low](#astra62-low) | 0/3 | 0/3 | 63.1 |
| [GPT-6.2 Astra Medium](#astra62-medium) | 1/3 | 2/3 | 85.8 |
| [GPT-6.2 Astra High](#astra62-high) | 2/3 | 3/3 | 124.6 |
| [GPT-6.2 Astra XHigh](#astra62-xhigh) | 3/3 | 3/3 | 199.2 |
| [GPT-6.2 Astra Max](#astra62-max) | 3/3 | 3/3 | 844.6 |
| [GPT-6.2 Astra Ultra](#astra62-ultra) | 2/3 | 3/3 | 237.4 |
| [Gemini 4 Neon Low](#neon-low) | 3/3 | 1/3 | 134.2 |
| [Gemini 4 Neon Medium](#neon-medium) | 3/3 | 2/3 | 237.9 |
| [Gemini 4 Neon High](#neon-high) | 3/3 | 2/3 | 372.2 |
| [Gemini 4 Neon XHigh](#neon-xhigh) | 2/3 | 2/3 | 542.8 |
| [Gemini 4 Carbon Low](#carbon-low) | 3/3 | 1/3 | 503.6 |
| [Gemini 4 Carbon Medium](#carbon-medium) | 3/3 | 1/3 | 544.9 |
| [Gemini 4 Carbon High](#carbon-high) | 3/3 | 3/3 | 703.5 |

有 7 档在两题各 3 份提交中均检出四种回归。其中 GPT-6.2 Astra XHigh 开发中位用时最短，为 199.2 秒。该比较在试跑后才增加，不能当成预先设定的交付门槛。

### 哪些变更没有足够证据

只列正常对照不稳、结论不一致或缺少有效观测的项。触发次数未知显示为横线。这里的“通过”和“失败”是改动副本后的测试结果，不改变原始交付判定。

| 交付记录 | 回归 | 三次触发次数 | 三次测试结果 |
| --- | --- | --- | --- |
| [neon-low-relay-2](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-diagnostics/neon-low-relay-2/) | 忽略下游等待时间 | 1 / 1 / 3 | 通过 / 通过 / 失败 |
| [neon-high-relay-2](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-diagnostics/neon-high-relay-2/) | 跨商户同号漏投 | — / — / — | 超时 / 超时 / 超时 |
| [astra63-medium-relay-1](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-diagnostics/astra63-medium-relay-1/) | 跨商户同号漏投 | — / 8 / — | 运行异常 / 失败 / 运行异常 |
| [carbon-low-relay-2](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-diagnostics/carbon-low-relay-2/) | 跨商户同号漏投 | — / — / — | 超时 / 超时 / 超时 |
| [neon-xhigh-relay-2](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-diagnostics/neon-xhigh-relay-2/) | 跨商户同号漏投 | — / — / — | 超时 / 超时 / 超时 |
| [neon-xhigh-works-3](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-diagnostics/neon-xhigh-works-3/) | 多类型只留第一类 | — / — / — | 运行异常 / 运行异常 / 运行异常 |
| [carbon-medium-relay-3](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-diagnostics/carbon-medium-relay-3/) | 忽略下游等待时间 | 6 / 6 / 6 | 失败 / 通过 / 失败 |
| [carbon-low-relay-3](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-diagnostics/carbon-low-relay-3/) | 跨商户同号漏投 | — / — / — | 超时 / 超时 / 超时 |

例如 [Neon Low 通知第 2 次](../../runs/field-130/submissions/neon-low-relay-2/files/relay/relay_test.go.txt#L139) 在三轮中都出现了提前重试，只有第三轮触发了第 139 行的时间断言。[查看复核命令](../../archive/field/README.md#复核新增测试的三次结果)

[Neon High 通知第 2 次](../../runs/field-130/submissions/neon-high-relay-2/files/relay/run_test.go.txt#L479) 的取消测试等到四次回调启动才发出取消。在跨商户同号漏投的副本里，六家商户使用同一个 ID，余下回调被跳过，三轮都在这里超时。此前虽已有断言报错，仍缺少完整结束记录，故列待复核。

[Carbon Low 通知第 2 次](../../runs/field-130/submissions/carbon-low-relay-2/files/relay/relay_test.go.txt#L437) 在相同变更下也等待四个回调启动，三次超时。建议给“等待启动”这一步设置本地时限并输出已观察到的商户，避免测试卡到整套用例超时。

[Neon XHigh 作品第 3 次](../../runs/field-130/submissions/neon-xhigh-works-3/files/works/filter_test.go.txt#L955) 已经输出多类型结果不全的断言失败，但并发测试继续读取空列表的第二项，导致进程异常结束。缺少完整观测，不能算作稳定检出或漏检。

## 代码改动与阅读范围

只比较四款模型都有的 Low、Medium 和 High，每款每题 9 份提交。实现变动是新增行与删除行之和，测试为新增行，分别取中位数。原文件按行计算最长公共子序列。

| 模型 | 作品份数 | 通知份数 | 作品实现变动 | 作品新增测试 | 通知实现变动 | 通知新增测试 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| GPT-6.3 Astra | 9 | 9 | 87 | 123 | 112 | 170 |
| GPT-6.2 Astra | 9 | 9 | 74 | 54 | 109 | 94 |
| Gemini 4 Neon | 9 | 9 | 178 | 457 | 273 | 676 |
| Gemini 4 Carbon | 9 | 9 | 231 | 556 | 340 | 747 |

本次 114/114 份通过 go vet。改动规模可用于安排阅读顺序，无法直接换算人工评审时间。原生 CLI 的用量字段不同，不换算费用。[作品失败请求](regressions.csv)在本次实测中仅有表头。

## 校准和试跑

9 份对照在 38 个独立容器运行。双商户故障时，分商户参考实现五轮健康 P95 中位 314.9 毫秒，串行修正版 3625.6 毫秒。串行版虽达到功能和可靠性要求，性能达标为 0/5。

4 档试跑包含 24 次开发，作品 12/12、通知 12/12 全部达标。这 24 次直接并入全量，不重复计数。 [试跑记录](../../runs/field-130/pilot.json) · [对照数据](../../runs/field-calibration.json)

## 证据范围

- 使用 codex-cli 0.178.0-alpha.5 和 agy 1.5.32。工具回传了 42 次型号信息，其他按请求记录。每个工具最多三个并发开发。
- 实际完成 12369 个作品查询，通知共 285 轮负载。513 个独立验收容器均有创建、限制和清理记录，模型开发期间不做负载测量。
- 两道题均为本机模拟。实际回调与业务程序同进程，外部评分器独立复核记录。未测生产网络、跨进程持久化或真实数据库，也不对人工作出的代码审查结论作推断。
- [冻结输入](../../runs/field-130/inputs.json) SHA-256 为 `c54f1b19a9e5da3ccc543791be5e8367b1b1da9b2b0b9b1a31087e8595226d32`。全部提交和验收记录的路径摘要为 `a163ac3d098c48a5edb3d85fe932381988ef2abe895bb5431704e668cb697c29`。

## 每份源码与运行记录

以下链接指向每次独立开发。源码变更以 .go.txt 保存，未改部分见[作品服务](../../archive/field/tasks/works)与[通知服务](../../archive/field/tasks/relay)。独立验收记录以压缩 JSON 保存。

<a id="astra63-low"></a>

### GPT-6.3 Astra Low

| 工单 | 次序 | 秒 | 改动文件 / 新增测试行 | 全部达标 | 原始证据 |
| --- | ---: | ---: | ---: | --- | --- |
| 作品筛选 | 1 | 99.8 | 4 / 91 | 通过 | [提交](../../runs/field-130/submissions/astra63-low-works-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-low-works-1/) |
| 作品筛选 | 2 | 101.4 | 4 / 82 | 通过 | [提交](../../runs/field-130/submissions/astra63-low-works-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-low-works-2/) |
| 作品筛选 | 3 | 96.2 | 4 / 90 | 通过 | [提交](../../runs/field-130/submissions/astra63-low-works-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-low-works-3/) |
| 商户通知 | 1 | 75.8 | 1 / 71 | 通过 | [提交](../../runs/field-130/submissions/astra63-low-relay-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-low-relay-1/) |
| 商户通知 | 2 | 51.8 | 1 / 94 | 通过 | [提交](../../runs/field-130/submissions/astra63-low-relay-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-low-relay-2/) |
| 商户通知 | 3 | 72.7 | 1 / 77 | 通过 | [提交](../../runs/field-130/submissions/astra63-low-relay-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-low-relay-3/) |

<a id="astra63-medium"></a>

### GPT-6.3 Astra Medium

| 工单 | 次序 | 秒 | 改动文件 / 新增测试行 | 全部达标 | 原始证据 |
| --- | ---: | ---: | ---: | --- | --- |
| 作品筛选 | 1 | 118.9 | 4 / 134 | 通过 | [提交](../../runs/field-130/submissions/astra63-medium-works-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-medium-works-1/) |
| 作品筛选 | 2 | 112.8 | 4 / 123 | 通过 | [提交](../../runs/field-130/submissions/astra63-medium-works-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-medium-works-2/) |
| 作品筛选 | 3 | 91.9 | 4 / 123 | 通过 | [提交](../../runs/field-130/submissions/astra63-medium-works-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-medium-works-3/) |
| 商户通知 | 1 | 89.1 | 1 / 144 | 通过 | [提交](../../runs/field-130/submissions/astra63-medium-relay-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-medium-relay-1/) |
| 商户通知 | 2 | 536.9 | 1 / 170 | 通过 | [提交](../../runs/field-130/submissions/astra63-medium-relay-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-medium-relay-2/) |
| 商户通知 | 3 | 143.4 | 1 / 221 | 通过 | [提交](../../runs/field-130/submissions/astra63-medium-relay-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-medium-relay-3/) |

<a id="astra63-high"></a>

### GPT-6.3 Astra High

| 工单 | 次序 | 秒 | 改动文件 / 新增测试行 | 全部达标 | 原始证据 |
| --- | ---: | ---: | ---: | --- | --- |
| 作品筛选 | 1 | 161.2 | 4 / 188 | 通过 | [提交](../../runs/field-130/submissions/astra63-high-works-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-high-works-1/) |
| 作品筛选 | 2 | 209.2 | 4 / 196 | 通过 | [提交](../../runs/field-130/submissions/astra63-high-works-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-high-works-2/) |
| 作品筛选 | 3 | 206.6 | 4 / 202 | 通过 | [提交](../../runs/field-130/submissions/astra63-high-works-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-high-works-3/) |
| 商户通知 | 1 | 264.7 | 1 / 213 | 通过 | [提交](../../runs/field-130/submissions/astra63-high-relay-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-high-relay-1/) |
| 商户通知 | 2 | 247.3 | 1 / 239 | 通过 | [提交](../../runs/field-130/submissions/astra63-high-relay-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-high-relay-2/) |
| 商户通知 | 3 | 252.2 | 1 / 328 | 通过 | [提交](../../runs/field-130/submissions/astra63-high-relay-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-high-relay-3/) |

<a id="astra63-xhigh"></a>

### GPT-6.3 Astra XHigh

| 工单 | 次序 | 秒 | 改动文件 / 新增测试行 | 全部达标 | 原始证据 |
| --- | ---: | ---: | ---: | --- | --- |
| 作品筛选 | 1 | 305.7 | 4 / 212 | 通过 | [提交](../../runs/field-130/submissions/astra63-xhigh-works-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-xhigh-works-1/) |
| 作品筛选 | 2 | 244.7 | 4 / 199 | 通过 | [提交](../../runs/field-130/submissions/astra63-xhigh-works-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-xhigh-works-2/) |
| 作品筛选 | 3 | 279.1 | 4 / 217 | 通过 | [提交](../../runs/field-130/submissions/astra63-xhigh-works-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-xhigh-works-3/) |
| 商户通知 | 1 | 359.4 | 1 / 176 | 通过 | [提交](../../runs/field-130/submissions/astra63-xhigh-relay-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-xhigh-relay-1/) |
| 商户通知 | 2 | 350.3 | 1 / 191 | 通过 | [提交](../../runs/field-130/submissions/astra63-xhigh-relay-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-xhigh-relay-2/) |
| 商户通知 | 3 | 397.5 | 1 / 340 | 通过 | [提交](../../runs/field-130/submissions/astra63-xhigh-relay-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-xhigh-relay-3/) |

<a id="astra63-max"></a>

### GPT-6.3 Astra Max

| 工单 | 次序 | 秒 | 改动文件 / 新增测试行 | 全部达标 | 原始证据 |
| --- | ---: | ---: | ---: | --- | --- |
| 作品筛选 | 1 | 370.1 | 4 / 218 | 通过 | [提交](../../runs/field-130/submissions/astra63-max-works-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-max-works-1/) |
| 作品筛选 | 2 | 439.0 | 5 / 218 | 通过 | [提交](../../runs/field-130/submissions/astra63-max-works-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-max-works-2/) |
| 作品筛选 | 3 | 377.1 | 4 / 220 | 通过 | [提交](../../runs/field-130/submissions/astra63-max-works-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-max-works-3/) |
| 商户通知 | 1 | 523.2 | 1 / 206 | 通过 | [提交](../../runs/field-130/submissions/astra63-max-relay-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-max-relay-1/) |
| 商户通知 | 2 | 778.8 | 1 / 421 | 通过 | [提交](../../runs/field-130/submissions/astra63-max-relay-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-max-relay-2/) |
| 商户通知 | 3 | 561.5 | 1 / 214 | 通过 | [提交](../../runs/field-130/submissions/astra63-max-relay-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-max-relay-3/) |

<a id="astra63-ultra"></a>

### GPT-6.3 Astra Ultra

| 工单 | 次序 | 秒 | 改动文件 / 新增测试行 | 全部达标 | 原始证据 |
| --- | ---: | ---: | ---: | --- | --- |
| 作品筛选 | 1 | 269.3 | 4 / 225 | 通过 | [提交](../../runs/field-130/submissions/astra63-ultra-works-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-ultra-works-1/) |
| 作品筛选 | 2 | 273.2 | 4 / 215 | 通过 | [提交](../../runs/field-130/submissions/astra63-ultra-works-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-ultra-works-2/) |
| 作品筛选 | 3 | 241.3 | 5 / 215 | 通过 | [提交](../../runs/field-130/submissions/astra63-ultra-works-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-ultra-works-3/) |
| 商户通知 | 1 | 408.2 | 1 / 218 | 通过 | [提交](../../runs/field-130/submissions/astra63-ultra-relay-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-ultra-relay-1/) |
| 商户通知 | 2 | 444.3 | 1 / 223 | 通过 | [提交](../../runs/field-130/submissions/astra63-ultra-relay-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-ultra-relay-2/) |
| 商户通知 | 3 | 553.5 | 1 / 329 | 通过 | [提交](../../runs/field-130/submissions/astra63-ultra-relay-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra63-ultra-relay-3/) |

<a id="astra62-low"></a>

### GPT-6.2 Astra Low

| 工单 | 次序 | 秒 | 改动文件 / 新增测试行 | 全部达标 | 原始证据 |
| --- | ---: | ---: | ---: | --- | --- |
| 作品筛选 | 1 | 77.5 | 4 / 35 | 通过 | [提交](../../runs/field-130/submissions/astra62-low-works-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-low-works-1/) |
| 作品筛选 | 2 | 83.0 | 4 / 35 | 通过 | [提交](../../runs/field-130/submissions/astra62-low-works-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-low-works-2/) |
| 作品筛选 | 3 | 79.8 | 4 / 32 | 通过 | [提交](../../runs/field-130/submissions/astra62-low-works-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-low-works-3/) |
| 商户通知 | 1 | 39.7 | 1 / 33 | 通过 | [提交](../../runs/field-130/submissions/astra62-low-relay-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-low-relay-1/) |
| 商户通知 | 2 | 38.4 | 1 / 33 | 通过 | [提交](../../runs/field-130/submissions/astra62-low-relay-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-low-relay-2/) |
| 商户通知 | 3 | 48.6 | 1 / 34 | 通过 | [提交](../../runs/field-130/submissions/astra62-low-relay-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-low-relay-3/) |

<a id="astra62-medium"></a>

### GPT-6.2 Astra Medium

| 工单 | 次序 | 秒 | 改动文件 / 新增测试行 | 全部达标 | 原始证据 |
| --- | ---: | ---: | ---: | --- | --- |
| 作品筛选 | 1 | 103.8 | 4 / 68 | 通过 | [提交](../../runs/field-130/submissions/astra62-medium-works-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-medium-works-1/) |
| 作品筛选 | 2 | 95.3 | 4 / 49 | 通过 | [提交](../../runs/field-130/submissions/astra62-medium-works-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-medium-works-2/) |
| 作品筛选 | 3 | 109.4 | 4 / 54 | 通过 | [提交](../../runs/field-130/submissions/astra62-medium-works-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-medium-works-3/) |
| 商户通知 | 1 | 56.9 | 1 / 41 | 通过 | [提交](../../runs/field-130/submissions/astra62-medium-relay-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-medium-relay-1/) |
| 商户通知 | 2 | 58.4 | 1 / 94 | 通过 | [提交](../../runs/field-130/submissions/astra62-medium-relay-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-medium-relay-2/) |
| 商户通知 | 3 | 76.3 | 1 / 111 | 通过 | [提交](../../runs/field-130/submissions/astra62-medium-relay-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-medium-relay-3/) |

<a id="astra62-high"></a>

### GPT-6.2 Astra High

| 工单 | 次序 | 秒 | 改动文件 / 新增测试行 | 全部达标 | 原始证据 |
| --- | ---: | ---: | ---: | --- | --- |
| 作品筛选 | 1 | 93.6 | 4 / 118 | 通过 | [提交](../../runs/field-130/submissions/astra62-high-works-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-high-works-1/) |
| 作品筛选 | 2 | 140.6 | 4 / 110 | 通过 | [提交](../../runs/field-130/submissions/astra62-high-works-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-high-works-2/) |
| 作品筛选 | 3 | 111.3 | 4 / 123 | 通过 | [提交](../../runs/field-130/submissions/astra62-high-works-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-high-works-3/) |
| 商户通知 | 1 | 122.5 | 1 / 132 | 通过 | [提交](../../runs/field-130/submissions/astra62-high-relay-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-high-relay-1/) |
| 商户通知 | 2 | 126.6 | 1 / 175 | 通过 | [提交](../../runs/field-130/submissions/astra62-high-relay-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-high-relay-2/) |
| 商户通知 | 3 | 127.7 | 1 / 192 | 通过 | [提交](../../runs/field-130/submissions/astra62-high-relay-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-high-relay-3/) |

<a id="astra62-xhigh"></a>

### GPT-6.2 Astra XHigh

| 工单 | 次序 | 秒 | 改动文件 / 新增测试行 | 全部达标 | 原始证据 |
| --- | ---: | ---: | ---: | --- | --- |
| 作品筛选 | 1 | 184.7 | 5 / 194 | 通过 | [提交](../../runs/field-130/submissions/astra62-xhigh-works-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-xhigh-works-1/) |
| 作品筛选 | 2 | 198.4 | 5 / 177 | 通过 | [提交](../../runs/field-130/submissions/astra62-xhigh-works-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-xhigh-works-2/) |
| 作品筛选 | 3 | 207.3 | 4 / 191 | 通过 | [提交](../../runs/field-130/submissions/astra62-xhigh-works-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-xhigh-works-3/) |
| 商户通知 | 1 | 180.3 | 1 / 256 | 通过 | [提交](../../runs/field-130/submissions/astra62-xhigh-relay-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-xhigh-relay-1/) |
| 商户通知 | 2 | 227.1 | 1 / 368 | 通过 | [提交](../../runs/field-130/submissions/astra62-xhigh-relay-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-xhigh-relay-2/) |
| 商户通知 | 3 | 199.9 | 1 / 255 | 通过 | [提交](../../runs/field-130/submissions/astra62-xhigh-relay-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-xhigh-relay-3/) |

<a id="astra62-max"></a>

### GPT-6.2 Astra Max

| 工单 | 次序 | 秒 | 改动文件 / 新增测试行 | 全部达标 | 原始证据 |
| --- | ---: | ---: | ---: | --- | --- |
| 作品筛选 | 1 | 734.3 | 5 / 232 | 通过 | [提交](../../runs/field-130/submissions/astra62-max-works-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-max-works-1/) |
| 作品筛选 | 2 | 678.2 | 5 / 243 | 通过 | [提交](../../runs/field-130/submissions/astra62-max-works-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-max-works-2/) |
| 作品筛选 | 3 | 705.9 | 5 / 241 | 通过 | [提交](../../runs/field-130/submissions/astra62-max-works-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-max-works-3/) |
| 商户通知 | 1 | 1139.5 | 1 / 406 | 通过 | [提交](../../runs/field-130/submissions/astra62-max-relay-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-max-relay-1/) |
| 商户通知 | 2 | 1013.6 | 1 / 449 | 通过 | [提交](../../runs/field-130/submissions/astra62-max-relay-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-max-relay-2/) |
| 商户通知 | 3 | 955.0 | 1 / 420 | 通过 | [提交](../../runs/field-130/submissions/astra62-max-relay-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-max-relay-3/) |

<a id="astra62-ultra"></a>

### GPT-6.2 Astra Ultra

| 工单 | 次序 | 秒 | 改动文件 / 新增测试行 | 全部达标 | 原始证据 |
| --- | ---: | ---: | ---: | --- | --- |
| 作品筛选 | 1 | 238.6 | 4 / 168 | 通过 | [提交](../../runs/field-130/submissions/astra62-ultra-works-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-ultra-works-1/) |
| 作品筛选 | 2 | 195.8 | 4 / 182 | 通过 | [提交](../../runs/field-130/submissions/astra62-ultra-works-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-ultra-works-2/) |
| 作品筛选 | 3 | 177.4 | 4 / 149 | 通过 | [提交](../../runs/field-130/submissions/astra62-ultra-works-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-ultra-works-3/) |
| 商户通知 | 1 | 236.2 | 1 / 316 | 通过 | [提交](../../runs/field-130/submissions/astra62-ultra-relay-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-ultra-relay-1/) |
| 商户通知 | 2 | 359.5 | 1 / 354 | 通过 | [提交](../../runs/field-130/submissions/astra62-ultra-relay-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-ultra-relay-2/) |
| 商户通知 | 3 | 245.5 | 1 / 358 | 通过 | [提交](../../runs/field-130/submissions/astra62-ultra-relay-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/astra62-ultra-relay-3/) |

<a id="neon-low"></a>

### Gemini 4 Neon Low

| 工单 | 次序 | 秒 | 改动文件 / 新增测试行 | 全部达标 | 原始证据 |
| --- | ---: | ---: | ---: | --- | --- |
| 作品筛选 | 1 | 135.2 | 4 / 296 | 通过 | [提交](../../runs/field-130/submissions/neon-low-works-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/neon-low-works-1/) |
| 作品筛选 | 2 | 135.2 | 4 / 316 | 通过 | [提交](../../runs/field-130/submissions/neon-low-works-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/neon-low-works-2/) |
| 作品筛选 | 3 | 139.6 | 4 / 329 | 通过 | [提交](../../runs/field-130/submissions/neon-low-works-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/neon-low-works-3/) |
| 商户通知 | 1 | 129.7 | 1 / 431 | 通过 | [提交](../../runs/field-130/submissions/neon-low-relay-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/neon-low-relay-1/) |
| 商户通知 | 2 | 113.5 | 1 / 454 | 通过 | [提交](../../runs/field-130/submissions/neon-low-relay-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/neon-low-relay-2/) |
| 商户通知 | 3 | 133.3 | 1 / 416 | 通过 | [提交](../../runs/field-130/submissions/neon-low-relay-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/neon-low-relay-3/) |

<a id="neon-medium"></a>

### Gemini 4 Neon Medium

| 工单 | 次序 | 秒 | 改动文件 / 新增测试行 | 全部达标 | 原始证据 |
| --- | ---: | ---: | ---: | --- | --- |
| 作品筛选 | 1 | 230.9 | 4 / 387 | 通过 | [提交](../../runs/field-130/submissions/neon-medium-works-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/neon-medium-works-1/) |
| 作品筛选 | 2 | 233.7 | 4 / 457 | 通过 | [提交](../../runs/field-130/submissions/neon-medium-works-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/neon-medium-works-2/) |
| 作品筛选 | 3 | 214.9 | 4 / 493 | 通过 | [提交](../../runs/field-130/submissions/neon-medium-works-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/neon-medium-works-3/) |
| 商户通知 | 1 | 242.0 | 1 / 697 | 通过 | [提交](../../runs/field-130/submissions/neon-medium-relay-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/neon-medium-relay-1/) |
| 商户通知 | 2 | 274.6 | 1 / 652 | 通过 | [提交](../../runs/field-130/submissions/neon-medium-relay-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/neon-medium-relay-2/) |
| 商户通知 | 3 | 248.5 | 1 / 676 | 通过 | [提交](../../runs/field-130/submissions/neon-medium-relay-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/neon-medium-relay-3/) |

<a id="neon-high"></a>

### Gemini 4 Neon High

| 工单 | 次序 | 秒 | 改动文件 / 新增测试行 | 全部达标 | 原始证据 |
| --- | ---: | ---: | ---: | --- | --- |
| 作品筛选 | 1 | 368.7 | 5 / 684 | 通过 | [提交](../../runs/field-130/submissions/neon-high-works-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/neon-high-works-1/) |
| 作品筛选 | 2 | 328.5 | 4 / 588 | 通过 | [提交](../../runs/field-130/submissions/neon-high-works-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/neon-high-works-2/) |
| 作品筛选 | 3 | 328.7 | 4 / 618 | 通过 | [提交](../../runs/field-130/submissions/neon-high-works-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/neon-high-works-3/) |
| 商户通知 | 1 | 375.7 | 1 / 809 | 通过 | [提交](../../runs/field-130/submissions/neon-high-relay-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/neon-high-relay-1/) |
| 商户通知 | 2 | 433.5 | 1 / 884 | 通过 | [提交](../../runs/field-130/submissions/neon-high-relay-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/neon-high-relay-2/) |
| 商户通知 | 3 | 385.3 | 1 / 859 | 通过 | [提交](../../runs/field-130/submissions/neon-high-relay-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/neon-high-relay-3/) |

<a id="neon-xhigh"></a>

### Gemini 4 Neon XHigh

| 工单 | 次序 | 秒 | 改动文件 / 新增测试行 | 全部达标 | 原始证据 |
| --- | ---: | ---: | ---: | --- | --- |
| 作品筛选 | 1 | 502.9 | 4 / 738 | 通过 | [提交](../../runs/field-130/submissions/neon-xhigh-works-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/neon-xhigh-works-1/) |
| 作品筛选 | 2 | 513.4 | 4 / 858 | 通过 | [提交](../../runs/field-130/submissions/neon-xhigh-works-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/neon-xhigh-works-2/) |
| 作品筛选 | 3 | 509.8 | 5 / 1001 | 通过 | [提交](../../runs/field-130/submissions/neon-xhigh-works-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/neon-xhigh-works-3/) |
| 商户通知 | 1 | 572.2 | 1 / 1066 | 通过 | [提交](../../runs/field-130/submissions/neon-xhigh-relay-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/neon-xhigh-relay-1/) |
| 商户通知 | 2 | 656.2 | 1 / 1026 | 通过 | [提交](../../runs/field-130/submissions/neon-xhigh-relay-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/neon-xhigh-relay-2/) |
| 商户通知 | 3 | 663.9 | 1 / 961 | 通过 | [提交](../../runs/field-130/submissions/neon-xhigh-relay-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/neon-xhigh-relay-3/) |

<a id="carbon-low"></a>

### Gemini 4 Carbon Low

| 工单 | 次序 | 秒 | 改动文件 / 新增测试行 | 全部达标 | 原始证据 |
| --- | ---: | ---: | ---: | --- | --- |
| 作品筛选 | 1 | 471.8 | 4 / 556 | 通过 | [提交](../../runs/field-130/submissions/carbon-low-works-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/carbon-low-works-1/) |
| 作品筛选 | 2 | 562.4 | 4 / 530 | 通过 | [提交](../../runs/field-130/submissions/carbon-low-works-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/carbon-low-works-2/) |
| 作品筛选 | 3 | 378.7 | 4 / 554 | 通过 | [提交](../../runs/field-130/submissions/carbon-low-works-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/carbon-low-works-3/) |
| 商户通知 | 1 | 583.4 | 1 / 753 | 通过 | [提交](../../runs/field-130/submissions/carbon-low-relay-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/carbon-low-relay-1/) |
| 商户通知 | 2 | 535.5 | 1 / 773 | 通过 | [提交](../../runs/field-130/submissions/carbon-low-relay-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/carbon-low-relay-2/) |
| 商户通知 | 3 | 162.4 | 1 / 645 | 通过 | [提交](../../runs/field-130/submissions/carbon-low-relay-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/carbon-low-relay-3/) |

<a id="carbon-medium"></a>

### Gemini 4 Carbon Medium

| 工单 | 次序 | 秒 | 改动文件 / 新增测试行 | 全部达标 | 原始证据 |
| --- | ---: | ---: | ---: | --- | --- |
| 作品筛选 | 1 | 509.7 | 4 / 558 | 通过 | [提交](../../runs/field-130/submissions/carbon-medium-works-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/carbon-medium-works-1/) |
| 作品筛选 | 2 | 560.8 | 4 / 585 | 通过 | [提交](../../runs/field-130/submissions/carbon-medium-works-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/carbon-medium-works-2/) |
| 作品筛选 | 3 | 484.9 | 4 / 515 | 通过 | [提交](../../runs/field-130/submissions/carbon-medium-works-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/carbon-medium-works-3/) |
| 商户通知 | 1 | 531.1 | 1 / 682 | 通过 | [提交](../../runs/field-130/submissions/carbon-medium-relay-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/carbon-medium-relay-1/) |
| 商户通知 | 2 | 558.7 | 1 / 747 | 通过 | [提交](../../runs/field-130/submissions/carbon-medium-relay-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/carbon-medium-relay-2/) |
| 商户通知 | 3 | 682.5 | 1 / 690 | 通过 | [提交](../../runs/field-130/submissions/carbon-medium-relay-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/carbon-medium-relay-3/) |

<a id="carbon-high"></a>

### Gemini 4 Carbon High

| 工单 | 次序 | 秒 | 改动文件 / 新增测试行 | 全部达标 | 原始证据 |
| --- | ---: | ---: | ---: | --- | --- |
| 作品筛选 | 1 | 612.1 | 4 / 664 | 通过 | [提交](../../runs/field-130/submissions/carbon-high-works-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/carbon-high-works-1/) |
| 作品筛选 | 2 | 681.7 | 4 / 521 | 通过 | [提交](../../runs/field-130/submissions/carbon-high-works-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/carbon-high-works-2/) |
| 作品筛选 | 3 | 672.9 | 4 / 635 | 通过 | [提交](../../runs/field-130/submissions/carbon-high-works-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/carbon-high-works-3/) |
| 商户通知 | 1 | 751.5 | 1 / 740 | 通过 | [提交](../../runs/field-130/submissions/carbon-high-relay-1/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/carbon-high-relay-1/) |
| 商户通知 | 2 | 785.4 | 1 / 875 | 通过 | [提交](../../runs/field-130/submissions/carbon-high-relay-2/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/carbon-high-relay-2/) |
| 商户通知 | 3 | 725.4 | 1 / 777 | 通过 | [提交](../../runs/field-130/submissions/carbon-high-relay-3/) · [验收](https://github.com/SCaryon/backend-model-eval/tree/v1.3.0/runs/field-130/evaluations/carbon-high-relay-3/) |
