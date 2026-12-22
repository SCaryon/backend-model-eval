# 后端工单 R2 · Gemini Medium 试跑

**四个模型的业务与回归都通过了 6/6。这组题能证明它们做到了哪些事，暂时区分不出谁的后端能力上限更高。** 合规验收为 23/24。唯一例外是 Hydrogen 在大档对账题把 3 个新用例追加到了要求保留的测试文件，也没有留下指定的定位文档。单独恢复原测试核验业务、原样运行全部提交内测试，两者都通过。未计 AC 的原因是修改受保护文件。

[交互验收榜](index.html) · [题目修订与复核](review.md) · [逐份判分与用量](results.json)

## 这次能回答什么

- **能在多大的工程里定位问题。** 四者都修好了 20,123 行、164 个业务源码文件的多端未读问题，能处理上界滞后、重复通知和数据库拒绝写入。实际只改动 2 到 5 个业务文件。16,303 行对账题的正确提交均涉及 3 个业务文件和 2 个包。
- **能跨几个项目交付。** 四者都交付了涉及 4 个独立 Go 模块的聊天记录在线迁移。业务改动覆盖 10 到 18 个文件、10 到 17 个包。三档场景从 517 条到 8,193 条初始消息，包含在线收发、撤回、进程重启、旧区断开和带增量回切。这里验证的是本地合成场景，不覆盖跨主机故障和生产容量。
- **修验收带来了什么变化。** 单独重放回切检查时，四份真实交付都被旧逻辑拒绝。差量只有几条时，一次维护就能切回，旧检查却还在先前服务区找新写入。这个错误足以掩盖四者都能交付的事实。
- **怎么选模型。** Helium 在这 6 份工程里全部合规通过，交付耗时中位数最短，为 2 分 05 秒。相似的 Go 维护任务可先试它，保留项目回归。单看迁移题，Hydrogen 最快，用时 4 分 39 秒。不同任务的次序会变化，且每个组合只有一次观测。
- **暂时不能推断的部分。** 只测了 Gemini 四个系列的 Medium，且同一业务做了不同规模的变体。无法据此得出跨代提升百分比、GPT 对比、最佳思考强度或真实生产成功率。

## 下一步怎么测出上限

保留对账与未读各一档做回归。下一轮优先在迁移工单上做一组递进任务，依次增加新旧版本混跑、跨服务中断后的恢复、有限维护预算下的持续增量追平。每一级先准备两种正确解和能区分该级业务要求的错误解，复核后冻结。现有基础版已经包含停机重启与有限增量，新增级别应明确要求更长的混跑窗口或独立服务故障，避免重复计分。

按同一客户端、同一题包、相同时间预算做两代模型配对，先比较 Medium。每个组合至少跑 3 个独立样本，汇报原始通过次数和失败后果。只有在出现反复失败的难度上再对照 Low、Medium、High，衡量提高强度能否稳定补救。这是下一轮建议，本次未发起这些调用。

## 同一强度的对照

| 模型 | 业务与回归通过 | 合规 AC | 单份交付中位耗时 | 新建测试文件的交付 | 附定位文档¹ |
|---|---:|---:|---:|---:|---:|
| Carbon | 6/6 | 6/6 | 13分02秒 | 6/6 | 5/5 |
| Helium | 6/6 | 6/6 | 2分05秒 | 6/6 | 5/5 |
| Neon | 6/6 | 6/6 | 5分16秒 | 6/6 | 5/5 |
| Hydrogen | 6/6 | 5/6 | 2分48秒 | 5/6 | 4/5 |

¹ 对账和多端未读要求 DIAGNOSIS.md。只登记文件是否存在，说明质量没有折算成 AC。修改原有测试文件不算新建。未附自测和自测已通过是两种不同状态。

每个模型在每份工程只作答一次。**业务通过**表示隐藏检查、固定旧回归和提交内已有测试通过。**合规 AC** 还要求保留明确禁止修改的文件。出现交付违规时，另用原测试配原提交的业务代码核对功能，原始交付仍然保留。没有让答题模型根据失败信息重写。

## 工程有多大，模型改了多少

| 工程 | 起始 Go 行数 | 文件 / 包 | 交付改动业务文件 | 涉及包 | 涉及模块 | 新增行 | 删除行 | 业务通过 | 合规 AC |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 对账 S | 1,275 | 12 / 4 | 3 | 2 | 1 | 4–16 | 3–4 | 4/4 | 4/4 |
| 对账 M | 7,741 | 45 / 11 | 3 | 2 | 1 | 4 | 3 | 4/4 | 4/4 |
| 对账 L | 16,303 | 85 / 22 | 3 | 2 | 1 | 4–8 | 3 | 4/4 | 3/4 |
| 未读 B | 5,040 | 54 / 12 | 1–4 | 1–2 | 1 | 71–162 | 21–35 | 4/4 | 4/4 |
| 未读 D | 20,123 | 164 / 34 | 2–5 | 2 | 1 | 70–236 | 23–46 | 4/4 | 4/4 |
| 在线迁移 | 725 | 18 / 18 | 10–18 | 10–17 | 4 | 341–1534 | 25–131 | 4/4 | 4/4 |

行数按 Linux ARM64 下的 Go 有效代码统计，排除三方依赖、自动生成代码和测试文件。业务改动按新增、删除和变化的非测试 Go 文件计数。增删行按这些文件的文本差异计算，包含注释和格式调整，不拿代码量衡量质量。列的是本次实际跨度，不能推断最少必须改动多少文件。四个独立 Go 模块在同一份交付中，共享一个本地数据目录。

### 同题扩仓的耗时

| 模型 | 对账 S | 对账 M | 对账 L | 未读 B | 未读 D | 迁移 |
|---|---:|---:|---:|---:|---:|---:|
| Carbon | [10分12秒](evidence/carbon-S/grade.json) | [8分55秒](evidence/carbon-M/grade.json) | [7分50秒](evidence/carbon-L/grade.json) | [15分52秒](evidence/carbon-IM-B/grade.json) | [19分06秒](evidence/carbon-IM-D/grade.json) | [24分22秒](evidence/carbon-move/grade.json) |
| Helium | [1分00秒](evidence/helium-S/grade.json) | [1分18秒](evidence/helium-M/grade.json) | [1分59秒](evidence/helium-L/grade.json) | [2分12秒](evidence/helium-IM-B/grade.json) | [2分44秒](evidence/helium-IM-D/grade.json) | [7分07秒](evidence/helium-move/grade.json) |
| Neon | [2分44秒](evidence/neon-S/grade.json) | [3分02秒](evidence/neon-M/grade.json) | [4分00秒](evidence/neon-L/grade.json) | [6分32秒](evidence/neon-IM-B/grade.json) | [8分41秒](evidence/neon-IM-D/grade.json) | [10分35秒](evidence/neon-move/grade.json) |
| Hydrogen | [1分30秒](evidence/hydrogen-S/grade.json) | [2分05秒](evidence/hydrogen-M/grade.json) | [1分56秒](evidence/hydrogen-L/grade.json) | [3分32秒](evidence/hydrogen-IM-B/grade.json) | [6分01秒](evidence/hydrogen-IM-D/grade.json) | [4分39秒](evidence/hydrogen-move/grade.json) |

耗时从启动客户端到拿到最终回复，包含模型和工具等待，不含后续验收。按 6 路启动，升到 9 路，单系列并发上限 3 路。每份限时 45 分钟。行内链接打开对应的原始判分。

## 对照证据

**一次就能回切的实现。** [Neon](supplement/neon-move-previous.json)、[Carbon](supplement/carbon-move-previous.json)、[Helium](supplement/helium-move-previous.json)、[Hydrogen](supplement/hydrogen-move-previous.json) 的原交付在 517 条数据上被修订前的检查拒绝，修订后通过。两版观察程序读取同一份已交付的业务源码。该对照在正式作答后另行重放，未用于改变规则。

| 模型 | 517 条回切轮数 | 2,049 条 | 8,193 条 | 原提交 |
|---|---:|---:|---:|---|
| Neon | 1 | 3 | 6 | [源码差异](evidence/neon-move/changes.diff) |
| Carbon | 1 | 2 | 2 | [源码差异](evidence/carbon-move/changes.diff) |
| Helium | 1 | 2 | 2 | [源码差异](evidence/helium-move/changes.diff) |
| Hydrogen | 1 | 2 | 2 | [源码差异](evidence/hydrogen-move/changes.diff) |

**回归能否抓住根因。** 12 份对账交付中，5 份在原整套交叉回放中检出 3/3。逐条对照每个新增用例在交付版、正确参考版和单缺陷版的表现，有 11 份能分别指出全部三个缺陷。仅把在前两个版本通过、相应单缺陷版本失败的用例作为检出证据。

[helium-L](supplement/helium-L.json)、[carbon-M](supplement/carbon-M.json)、[neon-S](supplement/neon-S.json)、[carbon-S](supplement/carbon-S.json)、[helium-S](supplement/helium-S.json)、[hydrogen-S](supplement/hydrogen-S.json) 的用例还要求统一返回 UTC。参考解原先保留时区，代表同一瞬间也会触发附加断言。把参考解的时区表示统一后，这些测试全部通过。保留原始的不可移植标记与单项证据，未更改任何提交或 AC。

**文档变更复核。** Carbon 的迁移交付在 README 末尾加了链接，指向新增的交付说明。题目允许补充说明。[直接保留该文件与使用原文件的两次复核](supplement/carbon-move-docs.json)都通过。没有修改业务源码、旧测试、验收阈值或模型的交付副本。

### 例外交付

- [hydrogen-L](evidence/hydrogen-L/grade.json)　对账功能和回归均通过。把 3 项新增回归测试追加到了受保护的 main_test.go，原用例仍在。交付文件不符合明确要求，未计 AC。 [查看代码差异](evidence/hydrogen-L/changes.diff)

## 执行与边界

- 8 次只读复核，24 次 agy Gemini Medium 作答，每份均有独立会话和目录，客户端返回的模型标识与请求一致。实际并发峰值 9 路，首份启动至末份交卷为 34分34秒。本轮未调用 GPT 作答。
- agy 自报总用量约 3,881,832 tokens，另有只读复核约 1,028,672 tokens。记录采用客户端 total_tokens，不推算计费或剩余额度。
- 已显式禁止记忆、旧会话、旧答案和外部搜索。作答工具记录未显示调用外部搜索、记忆或其他助手。agy 未提供本次能验证的内置记忆总开关，因此不能仅凭工具记录保证零隐式上下文。Mac 日常设置不变。
- 核对 749 个因本机路径别名触发的告警。另有 3 份由评审单独核对工具调用，详见每份交付的 path-review.json。每份交付包含原判和增量，文档中指向临时目录的链接改为相对路径，原文哈希另存。
- 所有业务验收使用无网络的 Linux ARM64 容器。每份工程只采样一次，数据为合成数据。单次运行适合展示具体交付差异，不能估算长期成功率或跨代提升比例。

[验收榜](index.html) · [评审及复现](review.md) · [冻结规则](gate.json) · [原始成绩与逐项检出](results.json) · [题包清单](catalog.json)
