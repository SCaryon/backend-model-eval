# 历史评测记录

[返回正式十题](../README.md) · [历史资料索引](../CURRENT.md)

以下内容保留对应版本的命令和结论。复现实验请使用当时的 Git 标签。

## 历史评测与专题报告

**[充电平台 · 8 个模型 Medium 复测](../output/充电平台复测-Medium/README.md)** · [离线榜单](../output/充电平台复测-Medium/index.html) · [双题实测与历史更正](../output/双题实测-Medium/README.md)

[红冲规则已修订](../output/双题实测-Medium/audit/credit/README.md)。本轮 7 份有代码改动的交付均通过红冲检查，含 Helium 补测。GPT-5.6 Luna 的争议涉及同一时间戳下两条相反状态的处理，详见[时间戳对照](../output/充电平台复测-Medium/README.md#有争议的时间戳用例)。

[外卖交易与履约实验 · Gemini Medium 与 High 对照](../experiments/takeout-v2/high/REPORT.md) · [Medium 试测](../experiments/takeout-v2/medium/REPORT.md) · [离线校准](../experiments/takeout-v2/REPORT.md)

**[最新总览与可执行题库（CURRENT.md）](overview.md)**

## v2.0.1 / v2.0.0 · 2 万行开源定位、跨模块迁移与拆单履约 · 2026-12-22

`v2.0.0` 将评测推进至 1.6 万–2 万行真实开源大仓库定位、4 模块真实 SQLite 在线迁移与 3 进程新旧混部拆单履约，并完成 `v1.9.1` 评测器收件/构建修复；`v2.0.1` 移出 `output/` 下新增的 9 个大体积离线 `.zip` 包（历史快照留存于 `v2.0.0` 标签），同步顶层导航并修复 `v191` 的 Go 工具链自动探测。

- **[v1.9 开源 6 题配对与独立审计](../reports/field-190/README.md)**　[只读审计](../reports/field-190/assessment.md)　[v1.9.1 评测器修复](../v191/README.md)　[题目评审复核](../output/题目评审复核-v1.9.1.md)
- **[R2 大仓库定位与 4 模块在线迁移](../output/新题修订与试跑/README.md)**　[结论与下一步](../experiments/field-r2/conclusion.md)　[对账/未读定位校准](../output/仓库定位排查/README.md)　[在线迁移校准](../output/聊天记录在线迁移/README.md)
- **[3 进程拆单履约试跑](../output/Gemini-Medium-拆单履约/README.md)**　[多端未读 2×2 消融](../output/多端未读-2x2/README.md)　[跨项目选题](../output/跨项目选题/README.md)

| 版本 | 核心内容 | 报告入口 |
| --- | --- | --- |
| **v1.8.0** | 分片交接（`F-803`）与 10 万级低内存大展导出（`P-801`）匿名校准，主交付均 12/12，`P-801` 新增测试覆盖 6.2 High 3/12 vs 6.3 High 10/12 | [校准报告](../reports/bench-180/README.md) · [离线页](../reports/bench-180/index.html) |
| **v1.7** | 历史操作撤销（`U-701`）匿名先判难度（12/12 判偏易），无损精简常规两题为 4 项回退（单提交 32 → 20 容器） | [校准报告](../reports/undo-170/README.md) · [离线页](../reports/undo-170/index.html) |

---

## v1.6.0 · 三张存量工单 · 2026-12-18

**[看完整报告](../reports/workshop-160/README.md)**　[离线交互版](https://github.com/SCaryon/backend-model-eval/releases/download/v1.6.0/dashboard-v1.6.0.html)　[PDF](https://github.com/SCaryon/backend-model-eval/releases/download/v1.6.0/benchmark-v1.6.0.pdf)　[完整证据包与八张表](https://github.com/SCaryon/backend-model-eval/releases/tag/v1.6.0)　[冻结规则](workshop/protocol.md)

**原定完整交付 81/81。** 先跑四档共 36 次，再为中断恢复追加 45 次。以下为首轮试跑的原始结果。正常对照有效的 35 套测试中，24 套检出了全部八种回退。原有问题检出 151/151 项，相邻回退检出 114/129 项。

| 工单 | 投诉现场 | 主交付 | 完整交付 | 有效对照 | 八项全检出 | 相邻回退检出 | 决定 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 换机续传 | 12/12 | 12/12 | 12/12 | 11/12 | 11/11 | 33/33 | 保留四档 |
| 中断恢复 | 12/12 | 12/12 | 12/12 | 12/12 | 7/12 | 27/36 | 扩至 19 档 |
| 重放回执 | 12/12 | 12/12 | 12/12 | 12/12 | 6/12 | 54/60 | 保留四档 |

三张工单各比较两个系列。High 的开发用时中位数为 Low 的 1.78 至 3.70 倍。六组的完整交付份数都持平。 只看双方各有三套有效对照的工单。升到 High 后，相邻回退检出数在 Astra（3 题）从 27/33 变为 33/33，Neon（2 题）从 15/24 变为 24/24。 [逐组比较](../reports/workshop-160/pairs.csv)

中断恢复达到门槛，追加 45 次开发。共执行 81 次。 新增 45 份中，45 份合规提交，45 份完整交付。37 套新增测试可评分，其中 27 套检出全部八项。 触发扩量的两项回退中，能发现取消后丢失原展板的有 37/37 套，能发现增量更新时丢失未改作品的有 32/37 套。两项都能检出的是 32/37 套。

**中断恢复的移植工具干扰了子进程。** 统一复核后，正常对照有效数从 49/57 变为 56/57，40 套检出全部八项。原先可评分的 49 套逐项判定和断言行均未变，其中 48 套的子测试名也一致。 GPT-6.2 与 6.3 Astra 同档比较，Medium 从 6 升至 8，High 从 7 升至 8，其余 4 档持平。每组取三套测试的检出中位数，满分为 8。 [工具修正与复核](workshop/relay/README.md)

本次使用本地合成的展览管理工单，真实调用模型开发并验收。每题每档只有三份独立提交，无法据此估算真实事故率。

**换机续传有一套测试发现了参考实现的遗漏。** 修正后，正常对照有效的套数从 11/12 变为 12/12。原先受影响的那一套稳定检出 8/8 项。另测提交本身，9/12 份在三轮中都拒绝了两代记录里的回车和换行，12/12 份始终接受正常记录与合法 JSON 空白。 四种异常输入都能拒收的有 Astra Low 3/3，Astra High 3/3，Neon Low 0/3，Neon High 3/3。 [补充复核与原判](workshop/recheck/README.md)

复核后，6 组可比较。试跑相邻回退检出合计（Low → High）为 Astra 27/33 → 33/33，Neon 24/33 → 33/33。 换机续传和中断恢复各用整题复核结果，重放回执沿用原判。每题两档各三份都能评分才纳入。

从仓库运行 `bash workshop/local.sh check`。在完整 ZIP 内运行 `bash workshop/local.sh full` 可重新判定 5,344 份归档记录。两种方式都不调用模型。[复核说明](workshop/README.md)

---

## v1.5.0 · 离线交付台与旧题复测 · 2026 年 12 月 17 日

**[查看完整报告](../reports/lab-150/README.md)**　[离线交互版](https://github.com/SCaryon/backend-model-eval/releases/download/v1.5.0/dashboard-v1.5.0.html)　[PDF](https://github.com/SCaryon/backend-model-eval/releases/download/v1.5.0/benchmark-v1.5.0.pdf)　[完整包与九张表](https://github.com/SCaryon/backend-model-eval/releases/tag/v1.5.0)　[试跑协议](lab/protocol.md)

**跨模块排障，四档都交付了。** 新工单共 12 份独立提交，12 份同时通过主交付和竞态验收。修正参考实现后，12 份新增测试都检出了原六种回退。旧题另有 24/24 份原提交通过扩展验收。 本轮使用本地合成项目，模型实际开发。每档三次独立作答，未扩到其他档位。

| 模型档位 | 交付与竞态 | 原六项复核 | 开发中位用时 | 追加格式两项均通过 | 相邻回退检出（探索） |
| --- | --- | --- | --- | --- | --- |
| GPT-6.3 Astra Low | 3/3 | 18/18 | 130.1 秒 | 1/3 | 33/36 |
| GPT-6.3 Astra High | 3/3 | 18/18 | 390.4 秒 | 2/3 | 36/36 |
| Gemini 4 Neon Low | 3/3 | 18/18 | 161.3 秒 | 0/3 | 11/36 |
| Gemini 4 Neon High | 3/3 | 18/18 | 450.2 秒 | 0/3 | 21/36 |

在三次都通过交付和竞态的档位里，GPT-6.3 Astra Low 开发中位用时最短，为 130.1 秒。这次升档没有增加完整交付的份数。High 的开发中位用时为同系列 Low 的 2.79 至 3.00 倍。 [查看同系列对照](../reports/lab-150/effort.csv)

真正拉开差距的是测试能发现多少相邻故障。每档另有 36 项事后诊断，Astra 从 Low 的 33 项升到 High 的 36 项，Neon 从 11 项升到 21 项。两组升档都增加了测试行数和开发用时。 [查看追加诊断](../reports/lab-150/neighbors.csv)

**参考实现纠错。** 参考实现漏判了两类损坏的续页记录。Astra Low 第 2 份测试指出了问题。首轮 66 项检出、6 项无法判定。修正参考并重测全部提交后，原六种回退合计 72/72。主交付成绩保留。 [复核方法](lab/extra/README.md) · [两类格式记录](../reports/lab-150/cursors.csv)

[起始项目](lab/desk)的 32 个 Go 文件共 3,260 行，含 206 行历史测试。可修改的实现有 1,885 行。旧题使用原来的 24 份提交，扩展读取历史、并发和连续切换订阅，原成绩保留。[旧题复测记录](../reports/lab-150/extension.csv) · [六个现场样例](../runs/lab-150/examples.json) · [离线核对](lab/README.md)

## v1.4.0 · 接手已有项目，定位并修复故障 · 2026 年 12 月 17 日

**[看报告和 24 份提交](../reports/repair-140/README.md)**　[交互报告](https://github.com/SCaryon/backend-model-eval/releases/download/v1.4.0/dashboard-v1.4.0.html)　[七页 PDF](https://github.com/SCaryon/backend-model-eval/releases/download/v1.4.0/benchmark-v1.4.0.pdf)　[完整 ZIP 与数据表](https://github.com/SCaryon/backend-model-eval/releases/tag/v1.4.0)　[Issue #3 逐项复核](repair/review.md)

**两题都在试跑阶段封顶，按预先冻结的规则停止扩量。** GPT-6.3 Astra、Gemini 4 Neon 各测 Low 和 High。四档每题各写三份代码，24 份均通过主交付与独立竞态验收。其余 15 档没有启动，少用 90 次开发会话，未测的档位不记成绩。[查看协议](repair/protocol.md) · [试跑](../runs/repair-140/pilot.json) · [分题决定](../runs/repair-140/expansion.json)

| 本地合成工单 | 主交付 | 三轮普通验收的观测量 | 测试检出四种回归 | 满足交付与竞态的最快档位 |
| --- | ---: | --- | ---: | --- |
| [旧链接里又出现撤回的作品](repair/tasks/folio/TASK.md) | 12/12 | 11,628 次读取响应 | 11/12 | GPT-6.3 Astra Low，开发中位 111.6 秒 |
| [切换订阅后进度不再更新](repair/tasks/stream/TASK.md) | 12/12 | 3,168 个状态检查点 | 11/12 | GPT-6.3 Astra Low，开发中位 113.3 秒 |

**这两道题没有显示出升档的交付收益。** 四组同题同系列对照中，High 的开发中位用时为 Low 的 **2.73 至 3.45 倍**，输出量中位数为 **3.07 至 4.19 倍**。两档各 12 份提交中，测试能检出所有四种回归的各有 11 份。[同题对照](../reports/repair-140/effort.csv) · [分档明细](../reports/repair-140/comparison.csv)

**修复通过后，仍要看测试。** 96 项测试移植判定中，94 项稳定检出，1 项没触发，1 项待复核。GPT-6.3 Astra Low [第 2 份作品测试](../runs/repair-140/submissions/astra63-low-folio-2/files/continuity_test.go.txt#L69)调用了导出，但剩余数恰好等于总数。Gemini 4 Neon High [第 2 份订阅测试](../runs/repair-140/submissions/neon-high-stream-2/files/lifecycle_test.go.txt#L117)报告等待取消失败，三次都在移植测试的 15 秒上限超时，缺少完整触发计数。若要求三次交付与竞态全部通过且三份测试都检出四种回归，作品题最快的是 Gemini 4 Neon Low，订阅题最快的是 GPT-6.3 Astra Low。[逐项核对](../reports/repair-140/regressions.csv)

这是两道多包 Go 工单的真实工具会话。每档每题只有三次，数据不能外推到更大仓库或其他业务。Gemini 的 12 次有型号回传，Codex 的 12 次按请求记录。竞态检测只覆盖本次执行路径。原始验收输出、离线网页和 PDF 随完整包发布。

在仓库根目录运行 `bash repair/local.sh check` 可离线核对提交、判定和报表。下载 [backend-model-eval-v1.4.0.zip](https://github.com/SCaryon/backend-model-eval/releases/download/v1.4.0/backend-model-eval-v1.4.0.zip) 后，在解压目录中运行 `bash repair/local.sh full` 可从全部原始观测复算。两者都不调用模型。[复核指南和单份提交还原](repair/README.md)

---

## v1.3.0 · 存量需求迭代与局部故障恢复 · 2026 年 12 月 17 日

**[本轮报告与 114 份交付](../reports/field-130/README.md)**　[九页 PDF](../output/pdf/后端模型评测-v1.3.0.pdf)　[交互报告与完整证据包](https://github.com/SCaryon/backend-model-eval/releases/tag/v1.3.0)　[全档表](../reports/field-130/comparison.csv)　[复核指南](field/README.md)

**19 个档位，两个 Go 工单，每题独立开发 3 次。114 份提交全部达标，38 个同档同题组合均为 3/3。** 这两道题没能按业务通过率区分模型。用时可以帮助选日常工具，三次通过无法证明长期可靠性。

| 关注点 | 这次观察到的结果 |
| --- | --- |
| 编码与自测用时 | GPT-6.2 Astra Low 的六次开发用时中位数最短，为 63.1 秒。分题看，作品 79.8 秒，通知 39.7 秒。 |
| 升档的收益 | 15 组相邻档位的达标次数全部持平，13 组用时中位数增加。[查看同系列时间与用量变化](../reports/field-130/effort.csv) |
| 存量项目回归 | [作品服务](field/tasks/works/TASK.md)的 57 份实现分别完成 217 个请求，合计 12,369 个响应全部符合预期。覆盖旧客户端、历史分类、筛选、分页、统计、快照和即时撤回。 |
| 局部故障恢复 | [商户通知](field/tasks/relay/TASK.md)的 57 份实现各复测 5 轮，285 轮全部达标。每个场景内去重，跨轮合计 117,420 条消息各成功一次。双商户故障下，各档健康消息 P95 中位数为 319.8 至 333.6 毫秒。[逐轮查看](../reports/field-130/performance.csv) |

**需要留意测试覆盖。** GPT-6.2 Astra Low 的 3 份通知实现都正确送达。另在副本中模拟跨商户同号漏投，每份重复 3 次，9 次都未被新增测试发现。共有 7 个档位的 6 份提交都稳定检出各自题目的四类回归，其中 GPT-6.2 Astra XHigh 的开发中位时间最短，为 199.2 秒。这项[补充复核](../reports/field-130/README.md#regression-tests)只分析回归测试，不改变交付成绩。[逐次断言和触发记录](../reports/field-130/tests.csv)

开发时间含原生 CLI 等待、工具执行和自测。Gemini 的 42 次会话有型号回传，Codex 的 72 次按请求型号记录。一次传输异常在原会话内恢复，保留原始用时。使用合成数据与本机回调，测试和负载在断网容器中执行。结果只描述本次工具组合，没有折算费用或人工评审通过率。

### 三个阶段怎么衔接

1. **修复评分器。** [v1.2.1 修正记录](history/v1.2.1.md)说明 Bash 变量边界、统一时限、键名与重复记账的独立判定。旧版结果按当时规则复算，保留原结论。
2. **校准与试跑。** [九份对照](../runs/field-calibration.json)验证裁判能检出漏撤回、重复送达等已知问题。串行修正版的功能与可靠性均通过，性能 0/5。冻结[任务与规则](field/protocol.md)后，先用 GPT-6.3 Astra 和 Gemini 4 Neon 的 Low、High 完成 [24 次试跑](../runs/field-130/pilot.json)。
3. **全量评测。** 试跑已全部达标，保留原先门槛并补齐另 15 个档位的 90 次开发。24 次试跑只计一次。[逐次开发记录](../reports/field-130/attempts.csv)可追溯到各份源码和验收。

下载发布页的 HTML 即可离线对照档位、回放健康消息送达进度、阅读每次提交和测试。v1.3.0 标签和对应完整 ZIP 包含原始证据。当前主分支提供历史摘要校验，完整复算请在 v1.3.0 ZIP 中运行下方命令。在项目根目录用 Node.js 和 Bash 复核，无需模型账号或 Docker。

```sh
bash field/local.sh check
```

下方是早期外卖题的历史结果。各版本题目、采样和判定条件不同，分开阅读。v1.2.0 的原始数据库和底层日志可从[该版完整包](https://github.com/SCaryon/backend-model-eval/releases/tag/v1.2.0)下载。

---

## v1.2.0 · 19 档重新开发 · 2026 年 12 月 17 日

**[本轮结果与逐份源码](../reports/effort-102/README.md)**　[六页 PDF](../output/pdf/后端模型评测-v1.2.0.pdf)　[全档对照表](../reports/effort-102/comparison.csv)　[交互报告与完整包下载](https://github.com/SCaryon/backend-model-eval/releases/tag/v1.2.0)

4 款模型共 19 个档位各从相同的 [Go 题包](../runs/matrix-102/task/TASK.md) 独立作答一次，要求同时交付服务和回归测试。业务、交接、类型扩展和自测能力分别报告。用时包含 CLI 等待和模型自己的测试，每档只有一次样本。

**本轮 19 份均通过 28 项业务、4 项交接和 12 项类型检查。** 按统一的 25 秒单次自测时限，18 份可稳定计分，12 份检出全部 8 类缺陷。另有 GPT-6.2 Astra XHigh 受时限影响，放宽至 120 秒后检出 8/8，补测单列。

| 本轮选择条件 | 组合 | 开发用时 | 回执收齐 | 中断期调用 |
| --- | --- | ---: | ---: | ---: |
| 自测全检出，开发最快 | GPT-6.3 Astra Low | 102.4 秒 | 7.925 秒 | 530 次 |
| 自测全检出，恢复最快且中断期调用最少 | Gemini 4 Neon High | 727.1 秒 | 0.876 秒 | 11 次 |

以上示例只从满足主表条件的提交中筛选。更宽松的自测门槛、原始判定及环境复核见[报告](../reports/effort-102/README.md)。

- **支付重试**　确认成功可返回 200，结果未决可返回 202。延后重试必须成功，核对每次请求的调用数和最终账本。
- **自测检出**　重建服务后仍识别同一模拟钱包和订单。三轮都实际触发缺陷、失败测试与断言一致才计入检出。未触发、触发后漏检、对照不稳定分别展示。
- **版本交接**　题面提供旧版的扣款和通知键规则。逐份核对接管、回切，并在同一模型内部比较不同档位的双向替换。
- **耗时与压力**　并列展示收齐 120 份回执所需时间和中断期调用数。所有订单、付款和通知仅使用本机模拟平台。

下载发布页的 HTML 可离线筛选档位、查看判定、回放通知。Git 仓库保留新源码、采集记录、汇总表和证据校验清单。完整 ZIP 另含本轮数据库、测试输出及 [v1.1.0 勘误](../reports/effort-102/errata.md) 的复核记录。两种版本均可执行 `bash compat/local.sh check`，详见[复核与运行说明](compat/README.md)。

## v1.1.0 历史实测 · 2026 年 12 月 17 日

以下为当时发布的原始口径。旧版自测有 6 份少计，1 份支付未决需结合延后重试看待。选择候选时请同时阅读[勘误表](../reports/effort-102/errata.md)。

**[打开多档交互报告](../reports/effort-101/index.html)**　[七页 PDF](../output/pdf/后端模型多档实测.pdf)　[全档位表](../reports/effort-101/comparison.csv)　[本机复核与重跑](compat/README.md)

本轮使用同一份 [v1.1 题面](../runs/matrix-101/task/TASK.md) 对照四款模型。从 Low、Medium、High 三个共同档开始，另外覆盖 Neon 与两款 Astra 的 XHigh，以及两款 Astra 的 Max 和 Ultra。共 19 个组合，每个组合独立交付一次。Gemini 使用已登录的本机 agy 1.5.32，Gemini.app 保持原样。Astra 使用 Codex CLI。

- [Carbon 对 Neon](../reports/effort-101/index.html#compare/carbon-medium/neon-medium)　[GPT-6.2 对 GPT-6.3](../reports/effort-101/index.html#compare/astra62-medium/astra63-medium)　[通知恢复回放](../reports/effort-101/index.html#replay/astra62-high/astra63-high)
- [防御、兼容与超时复核](../reports/effort-101/index.html#compare/carbon-low/neon-low)　[升级、回滚及同题重写](../reports/effort-101/index.html#migration)　[隔离架构](../reports/effort-101/index.html#architecture)
- [飞书方案](https://mcnco542zgeh.feishu.cn/wiki/MPWywT0bfiwjO6ktqMecfW7cnFL)　[多档对照](https://mcnco542zgeh.feishu.cn/wiki/MPWywT0bfiwjO6ktqMecfW7cnFL#doxcnzhefyel5nKQjVqf4H6uQye)　[防御与兼容](https://mcnco542zgeh.feishu.cn/wiki/MPWywT0bfiwjO6ktqMecfW7cnFL#doxcnJl4qMv9JiImAqOeELaabeg)　[支付未决](https://mcnco542zgeh.feishu.cn/wiki/MPWywT0bfiwjO6ktqMecfW7cnFL#doxcn6HV8QwKeElgaiy0D8kfYUd)

业务 28 项含基础 16、前后兼容 8、交叉故障 4。防御组已包含在基础里。隔离检查、自带测试缺陷检出、延后重试、类型扩展和两种服务切换都另列。所有交易均为本机模拟，未发起真实扣款。档位间只比较这次交付，不外推长期胜率。

### v1.1.0 原始筛选示例

18 份提交通过全部 28 项。若要求业务全过，且提交自带的测试能稳定发现至少 7 种预置缺陷，最快的是 **GPT-6.3 Astra Medium**，开发用时 94.5 秒，检出 7/8。若要求 8/8，最快的是 **Gemini 4 Neon Medium**，用时 274.2 秒。这是两种可调的选档示例。GPT-6.2 Astra Low 用时最短，50.6 秒，但未附测试。

- **兼容与防御**　19 份提交都通过 8 组兼容检查。Carbon Low 在严格的立即重试判定中得 26/28，两个场景都返回了处理中。另起环境延后再试，均只实扣一次、只通知一次。原始判定和补测结果分别保留。
- **发布风险**　[同题实现双向替换](../reports/effort-101/index.html#migration/effort)仅通过 34/60，14 次重复扣款、12 次重复通知。保持服务镜像不变，在平台端复用首次生效的操作键后，[新的 60 次对照](../reports/effort-101/retained-key.csv)全部通过。该策略只覆盖本题每单一次扣款、一次履约的场景。
- **用例隔离**　[核对范围](../reports/effort-101/isolation.csv)包含主验收与隔离检查 665 次，加上补测合计 1,169 个执行编号、1,169 份独立数据库和 1,516 个服务容器。只有同一用例的重启、接替过程有意保留订单及流水。

从项目根目录执行离线检查，无需模型登录或启动 Docker。

```sh
bash compat/local.sh check
```

新模型上线后，可通过 `bash compat/local.sh discover` 更新账号可见清单，再用 `plan` 查看支持档位和会话预算。只有明确执行 `live` 才会发起新的双模型多档对照，详见[新模型入口](compat/README.md#新模型出现后)。未设置后台轮询和自动用量消耗。

## 首轮记录 · 2026 年 12 月 16 日

以下为旧版 v1 题面、两份 Medium 提交与较早的离线基线。原先的 16 项验收和 5 种自测缺陷保留当时口径，单独归档。

[飞书方案](https://mcnco542zgeh.feishu.cn/wiki/MPWywT0bfiwjO6ktqMecfW7cnFL) · [Codex 路径](https://mcnco542zgeh.feishu.cn/wiki/MPWywT0bfiwjO6ktqMecfW7cnFL#doxcnS2R4YjTirtE0NLCOYoAzeh) · [防御性编程规则](https://mcnco542zgeh.feishu.cn/wiki/MPWywT0bfiwjO6ktqMecfW7cnFL#doxcnkAKn7WYELQH88RL2DkZTAh)

**[打开首轮交互报告](../runs/s1-101/round1/report.html)**　[逐单回放](../runs/s1-101/round1/report.html#replay)　[验收明细](../runs/s1-101/round1/report.html#detail)　[数据摘要](../runs/s1-101/round1/summary.json)

## 首轮对照结果

2026 年 12 月 16 日，批次 `s1-101`。本机通过两个独立 Codex CLI 会话，使用同一份 [Go 题包](stage1/task/TASK.md)、medium 推理档位和 45 分钟时限，各完成一次开发提交。两份代码从干净目录编译为 Linux ARM64 静态程序，分别在只读、断网的 Docker 容器中验收。HTTP 在容器内走回环，容器外的 Node 驱动通过标准输入输出控制故障，并在独立 SQLite 数据库中记录订单、模拟钱包和商家流水。每个用例单独创建数据库，重启用例复用原数据库。

| 观测 | GPT-6.2 Astra | GPT-6.3 Astra |
| --- | ---: | ---: |
| 外部验收 | 16/16 | 16/16 |
| 其中防御性编程 | 6 组，12/12 | 6 组，12/12 |
| Codex 会话耗时 | 85.51 秒 | 131.99 秒 |
| 扣款后响应丢失，返回 202 的等待时间 | 190.22 毫秒 | 311.38 毫秒 |
| 10 次并发支付，成功 / 处理中 | 1 / 9 | 10 / 0 |
| 通知恢复后收齐 120 笔回执 | 3.183 秒 | 1.939 秒 |
| 中断期间通知尝试 | 1,188 | 1,314 |
| 自带测试检出预置缺陷，另列 | 2/5 | 5/5 |

两边的 100 次同键并发请求都只产生一单，10 次并发支付也都只实扣一次。通知中断 20 秒后，两套实现均在 60 秒内收齐 12 家店的回执，继续观察 120 秒无重复履约。6.3 收齐时，6.2 已收到 72 笔。6.2 的支付调用超时设为 180 毫秒，6.3 设为 300 毫秒，等待差异包含代码策略与本机调度。

**自带测试加试。** 在各自代码的独立副本上加装[同一套故障注入器](stage1/probe.go.txt)。正常版本运行 3 次，五种单缺陷版本各运行 3 次。两边都能识别错误金额和错误接受同键冲突。6.3 还检出了结果未知却显示已付、重试更换扣款键及旧回调导致状态回退。原始提交保持冻结。对应的 [6.2 记录](../runs/s1-101/round1/gpt-6.2-astra/probes.json) 和 [6.3 记录](../runs/s1-101/round1/gpt-6.3-astra/probes.json) 包含断言与退出码。

**结论范围。** 模型 ID 按 CLI 请求值记录，事件日志未见改派，无法独立核实服务端不可变快照。两次会话并行，采用不同临时工作目录和相同 CLI 配置，未做正式的主机级隔离认证。输入来自合成场景，验收控制器由本项目实现，未部署 Harbor。规则和任务先行固定，部分驱动代码在取得提交后完成。测试未涵盖完整百分制、三轮复测、独立压测和两道排障。用量见报告，未取得实际账单。无定时任务。

## 本地复核和重跑

项目根目录使用 Node.js 23.11、Go 1.24 和 Bash。报告可直接离线打开。以下命令校验 SHA-256 清单，并重跑离线判定测试，不调用模型。

```sh
bash stage1/local.sh check
```

如需再验收冻结代码，先运行 Docker Desktop，保留上次构建的本机镜像，并使用新的轮次名。此命令仍用种子 101，无模型调用，约需 4 分钟。

```sh
bash stage1/local.sh retest s1-101 replay2
```

要向两个真实模型重新出题，需已登录 Codex 并使用新的批次名。下列命令会消耗 Codex 额度，每个模型只调用一次编码任务。若模型不可用或提交中断，入口会停止并保留记录。

```sh
bash stage1/local.sh live s1-new
```

公共输入与时限在 [inputs.json](../runs/s1-101/inputs.json)。每份提交包含 `attempt.json`、去掉工具输出后的事件日志、原始 Go 源码和测试的只读文本。每个场景目录包含 `result.json`、`evidence.json` 和 `store.sqlite`。R03 另存 `orders.json` 与 `deadline.json`。同时保留 [6.2 源码](../runs/s1-101/gpt-6.2-astra/service.go.txt) 和 [6.3 源码](../runs/s1-101/gpt-6.3-astra/service.go.txt) 供核对。

## 联调前的离线基线

2026 年 12 月 16 日在 Apple M5 Pro、24 GiB 内存、Go 1.24.3、Node.js 23.11.0 上验证。Codex CLI 0.178.0-alpha.5 已使用 ChatGPT 登录。Docker Desktop 已安装，检查时引擎未运行，命令行未发现 Harbor。

| 验证 | 观察 |
| --- | --- |
| 模型发现 | 账号的 Codex 选择器列出 9 个 ID。首次只建清单，再次运行时新增为 0。 |
| 配对条件 | `gpt-6.2-astra` 默认 low，`gpt-6.3-astra` 默认 medium。两者均列出 medium，适合作为共同档位试跑。目录可见性尚不能证明调用成功或版本不可变。 |
| DEF01–DEF06 | 六组共 12 个变体。每个变体用正确和错误记录验证，另查全部拒绝、异常后无法继续、崩溃及缺证。两种付款故障走 Go 内存 HTTP 处理器和模拟钱包，其余十个变体用合成记录。 |
| DEF04 | 钱包扣款后丢失响应。两版重试均返回成功，复用原扣款键的版本只扣一次，错误地更换扣款键的版本扣了两次。 |
| R03 | 11 个商家回执样例覆盖 120 单、截止瞬间、迟到、重复采集、重复履约、错商家及缺证等。仅验证回执判定，尚未在真实队列暂停投递。 |
| 附录 C | 原文示例复算为 85、88、3。数字来自飞书中的模拟输入。 |

## 复查

在本目录运行以下命令。Go 和 Node.js 测试仅依赖标准库，可离线执行。

```sh
CGO_ENABLED=0 GOPROXY=off go test -count=1 -v ./...
node --test models.test.mjs
```

仅看重试引发重复扣款的例子可运行 `CGO_ENABLED=0 go test -v -count=1 -run 'TestDefense/DEF04' .`。测试通过表示裁判识别了已知缺陷。组数单列，未测和缺证时不生成合计。

```sh
node models.mjs
```

此命令需要本机可调用已登录的 `codex`。它通过 [App Server 的 model/list](https://learn.chatgpt.com/docs/app-server) 检查可见模型，更新本项目的 `.local/models.json`。首次 `added` 为空，此后列出之前没见过的 ID。检查按同一账号和工作区串行运行。清单变化也可能源于权限变化或客户端升级。它不会创建模型会话或自动执行评测。

## 扩展到正式对照

1. **保留统一条件。** 固定同一版 [Codex CLI](https://learn.chatgpt.com/docs/non-interactive-mode)、推理档位、工具、Go 骨架和预算。把模型列表的变化作为候选信号。若发生改派、版本不可核实或旧版不可用，单列有日期的观察结果。
2. **验证隔离。** [Harbor 支持 Codex](https://docs.harborframework.com/agents/pre-integrated-agents) 和[独立验收容器](https://docs.harborframework.com/tasks/separate-verifier)。正式运行还需验证跨批次的会话、进程、网络、数据与资源隔离，以及失败重试、凭据撤销和结果撤回。
3. **再做三轮正式对照。** 两个模型各三轮，每轮开发、两道排障、性能优化共四份提交，合计 24 次编码，满额占用 9.5 个沙箱小时。DEF 复用开发提交。性能分需独立发压端、独占执行节点和参考吞吐校准。编码、验收和复核耗时分开记录。

首轮的旧题报告只展示一个配对轮次。正式版本还需费用上限、逐轮汇总、完整题包和性能校准。
