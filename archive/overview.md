# 历史评测记录

[返回正式十题](../README.md) · [历史资料索引](../CURRENT.md)

以下内容保留对应版本的命令和结论。复现实验请使用当时的 Git 标签。

## 历史专题 · v2.0.1

[外卖交易与履约实验 · Gemini Medium 与 High 对照](../experiments/takeout-v2/high/REPORT.md) · [Medium 试测](../experiments/takeout-v2/medium/REPORT.md) · [离线校准](../experiments/takeout-v2/REPORT.md)
[新题包 #1 · 优惠券分摊与混沌 Fuzzer](../experiments/coupon-chaos/README.md) · [新题包 #2 · 2.4 万行充电平台占桩计费与在线调价](../experiments/csms-parking/README.md) · [双题 Medium 实测](../output/双题实测-Medium/README.md)
[深水区 #1 · Raft 快照截断与 WGL 线性一致 KV](../experiments/raft-kv/README.md) · [深水区 #2 · 28 MiB 堆红线超内存磁盘 KV 四档量化](../experiments/lsm-quant/README.md) · [深水区 #3 · 2.4 万行充电平台跨三层幽灵串单排障](../experiments/csms-ghost/README.md) · [深水区 #4 · 三方异步清结算与跨切批日终对账核查](../experiments/ledger-audit/README.md)

## v2.0.0 新题实验与专题归档

本批实验覆盖万行开源仓库定位、2×2 提示/裁剪消融、4 模块真实 SQLite 在线迁移与 3 进程混部拆单履约，已归档于 `experiments/` 与 `output/`。大体积离线复核 `.zip` 包已通过 [`output/.gitignore`](../output/.gitignore) 移出 Git 主分支跟踪（历史快照仍保留于 `v2.0.0` 标签，仅保留旧版清单依赖的 `output/后端模型多档实测-完整包.zip`）。

| 专题 | 入口 | 核心观察 |
|---|---|---|
| **开源 6 题配对与独立审计 (`v1.9`)** | [实测报告](../reports/field-190/README.md) · [只读审计](../reports/field-190/assessment.md) · [题目复核](../output/题目评审复核-v1.9.1.md) | 剥离 Go 构建残留后 GPT-6.2 与 6.3 打平（6/6）；发现提示泄露与裁剪范围过小，及时停止扩榜 |
| **大仓库定位与 4 模块在线迁移 (R2)** | [试跑报告](../output/新题修订与试跑/README.md) · [结论](../experiments/field-r2/conclusion.md) · [定位校准](../output/仓库定位排查/README.md) | Gemini 4 系列 Medium 在 16k 行对账、20k 行原生 OpenIM SDK 与 4 模块 SQLite 迁移上业务全部 6/6（合规 23/24），Helium 中位 2m05s 最快 |
| **3 进程混部拆单履约** | [试跑报告](../output/Gemini-Medium-拆单履约/README.md) · [跨项目选题](../output/跨项目选题/README.md) | 48 字短工单、订单/仓库/履约 3 进程 8 种新旧混部组合；Helium/Neon/Carbon 33/33 通过，Hydrogen 因重启落盘空 map 触发 nil map panic 仅 0/33 |
| **多端未读 2×2 离线消融** | [复核报告](../output/多端未读-2x2/README.md) · [聊天在线迁移校准](../output/聊天记录在线迁移/README.md) | 验证“有无提示 × 裁剪/原生 SDK”四组裁判一致性，确认最小可行修复为 1 文件 1 包 |

## 当前评测器 · v1.9.1（含 v2.0.1 修复）

**[Go 工程评测器修复说明](../v191/README.md)**　[变更记录](../v191/CHANGELOG.md)　[合成回归](../v191/test/smoke.mjs)

可识别的 Go 缓存、测试程序和日志单列。正确实现不会仅因留下构建产物被判返工。主判与复跑共用相同的编译诊断；`v2.0.1` 补齐 `goBin()` 自动探测，避免非交互 shell 下单测找不到 `go`。此次维护不改变历史结论。

```sh
node --test v191/test/*.test.mjs v191/parallel/phase.test.mjs
```

## 既有题库 · v1.8.0

**[分片交接与大展导出校准报告](../reports/bench-180/README.md)**　[离线交互版](../reports/bench-180/index.html)　[校准规则](v18/protocol.md)　[复核说明](v18/README.md)

[默认题单](v18/catalog.mjs)保留两张有互补价值的原题。常规比较时两题都独立开发和验收，单列交付与测试检出。新题先单独校准，不计入常规成绩。

| 用途 | 工单 | 观察什么 | 历史全检出或校准报告 |
|---|---|---|---|
| 常规 | [中断恢复](workshop/tasks/restore/TASK.md) | 换展中途保存与取消、进度、未改作品能否保留 | 40/56 |
| 常规 | [重放回执](workshop/tasks/receipt/TASK.md) | 原计数、失败整批回滚、基线票据、同票改内容 | 6/12 |
| v1.8 校准 | [分片交接](v18/tasks/stream/TASK.md) | 短读、两代记录、错误后接续、有界内存 | [交付 12/12，检出 48/48](../reports/bench-180/README.md) |
| v1.8 校准 | [大展导出](v18/tasks/perf/TASK.md) | 10 万条编辑、32 路并发、内存峰值、P99 和吞吐 | [交付 12/12，检出 29/48](../reports/bench-180/README.md) |
| 历史复算 | [历史操作撤销](undo/tasks/undo/TASK.md) | 整理后撤销指定批次、增量交接、冲突和重试 | [12/12，判定偏易](../reports/undo-170/README.md) |

v1.8 两题均达到交付上限，保留作回归，暂不纳入正式比较。大展导出有 57/60 轮负载达标，所有提交都满足五轮至少过四轮的约定。

历史操作撤销已完成校准，交付 12/12，测试检出 48/48。按事先约定保留作回归用例，暂不列入正式比较。换机续传复核后 12/12 套测试全检出，移入归档。v1.1 至 v1.5 的独立开发工单也移入归档。[历史报告和原版复算](README.md)保留。旧模块兼容性仍须通过，各检查点不重复计分。

## 精简依据

运行 `node undo/slim.mjs` 可离线复算[上次三题](../reports/workshop-160/README.md)。对中断恢复、换机续传采用整题复核结果。81 份提交中 80 套测试可评分。每题只保留预选的 4 项回退，移出的 320 次判定全部检出。三题全检出均保持原来的 58 套，1,672 对同题测试的检出数差均未变。其中两道保留题仍为 46/68 套全检出。选项用过这批数据，未来试题须在开跑前固定。

每份可正常构建的提交，运行容器由 32 次降至 20 次。包含自测一次、业务三次、竞态一次、正常对照与四种回退各三次。减少的是验收工作量。v1.8 每张新题单独校准，每题 4 档各 3 次，共 24 次独立开发。性能题每份另有 5 轮独立大规模负载，最多 25 次验收。保留的两道旧题不消耗本次模型预算。

## 从仓库根目录使用

| 命令 | 用途 |
|---|---|
| `bash v18/local.sh` | 列出常规题和 v1.8 校准题 |
| `bash v18/local.sh status` | 查看 v1.8 进度 |
| `bash v18/local.sh check` | 复核 v1.8 档案与报告 |
| `bash v18/local.sh full` | 从完整包内的原始输出复算 v1.8 |
| `bash undo/local.sh` | 默认列出两张常规题、起始工程和四个检出项 |
| `bash undo/local.sh history` | 用历史记录重算两题的检出数 |
| `bash undo/local.sh accept R-407 已完成的项目目录` | 用本地 Docker 验收一份中断恢复实现。重放回执使用 B-552 |
| `bash undo/local.sh pilot` | 查看 v1.7 分组 |
| `bash undo/local.sh check` | 复算 v1.7 校准成绩、匿名判定和离线报告 |
| `bash undo/local.sh full` | 从本地归档的容器输出重新判定 v1.7 校准记录 |

以上入口都不会发起模型调用。检查报告只需要 Node，试跑用 Node 23。验收新项目需要本机 Go 1.24.3、arm64 Docker 和固定的竞态构建镜像。[v1.7 校准协议](undo/protocol.md) · [离线页面](../reports/undo-170/index.html) · [验收记录校验表](../reports/undo-170/evidence.sha256)
