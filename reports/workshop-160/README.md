# 修完眼前的 Bug，测试还守得住吗？

后端模型评测 v1.6.0　·　2026-12-18　·　[离线交互版](https://github.com/SCaryon/backend-model-eval/releases/download/v1.6.0/dashboard-v1.6.0.html)　[PDF](https://github.com/SCaryon/backend-model-eval/releases/download/v1.6.0/benchmark-v1.6.0.pdf)　[完整证据包与八张表](https://github.com/SCaryon/backend-model-eval/releases/tag/v1.6.0)

## 先看四档试跑

> 原判严格按开发前冻结的规则计算。两套补充复核分别处理参考副本对换行的解析、子进程输入被测试工具占用的问题。两套复核都使用原提交，不影响扩量决定。

**六组交付持平。** 36 次独立开发中，36 份通过了投诉现场的三轮检查，36 份达成完整交付。 正常对照有效的 35 套测试中，24 套检出了全部八种回退。原有问题检出 151/151 项，相邻回退检出 114/129 项。

同一份 Go 项目拆出三张独立工单。GPT-6.3 Astra、Gemini 4 Neon 各选 Low 和 High，每题每档三次全新开发。业务和现场材料是本地合成的。开发调用、工具计时、编译、重开进程和验收全部实际执行。

| 工单 | 投诉现场 | 主交付 | 完整交付 | 有效对照 | 八项全检出 | 相邻回退检出 | 决定 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 换机续传 | 12/12 | 12/12 | 12/12 | 11/12 | 11/11 | 33/33 | 保留四档 |
| 中断恢复 | 12/12 | 12/12 | 12/12 | 12/12 | 7/12 | 27/36 | 扩至 19 档 |
| 重放回执 | 12/12 | 12/12 | 12/12 | 12/12 | 6/12 | 54/60 | 保留四档 |

试跑 36/36 合规提交，36 份通过历史与新增测试，36 份三轮普通验收全部通过，36 份竞态版通过，0 份出现数据竞争报告。静态检查通过 36 份，未通过 0 份。普通轮次中另有 0 个响应因前一步无法恢复而受阻，不能当作独立根因。

## High 多花的时间换来了什么？

按 Low → High 阅读。三张工单各比较两个系列。High 的开发用时中位数为 Low 的 1.78 至 3.70 倍。六组的完整交付份数都持平。 按每档的检出中位数看，High 在 4 组检出更多，1 组持平，0 组更少。只看相邻回退，分别是 4、1、0 组。

| 工单 | 系列 | 完整交付 / 3 | 用时中位秒 | High 用时倍数 | 检出中位 / 8 | 相邻中位 | 输出倍数 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 换机续传 | GPT-6.3 Astra | 3 → 3 | 123.1 → 282.4 | 2.29× | 8 → 8 | 3/3 → 3/3 | 2.41× |
| 换机续传 | Gemini 4 Neon | 3 → 3 | 144.5 → 452.7 | 3.13× | 8 → 8 | 3/3 → 3/3 | 3.63× |
| 中断恢复 | GPT-6.3 Astra | 3 → 3 | 125.0 → 221.8 | 1.78× | 7 → 8 | 2/3 → 3/3 | 1.68× |
| 中断恢复 | Gemini 4 Neon | 3 → 3 | 149.4 → 405.1 | 2.71× | 6 → 8 | 1/3 → 3/3 | 3.65× |
| 重放回执 | GPT-6.3 Astra | 3 → 3 | 96.5 → 357.1 | 3.70× | 7 → 8 | 4/5 → 5/5 | 4.10× |
| 重放回执 | Gemini 4 Neon | 3 → 3 | 110.1 → 332.1 | 3.02× | 7 → 8 | 4/5 → 5/5 | 4.14× |

所有成本列均取单档三次开发的中位数，包含自测和等待。测试列以正常对照有效的套数计算，只有双方都具备三套有效对照时才比较检出差。相邻回退是八种回退中原工程未出现的那一部分，分母分别为 3、3、5。输出量由客户端报告，只作同工具对照。

### 三张工单合在一起看

每档恰好九次独立开发。只看双方各有三套有效对照的工单。升到 High 后，相邻回退检出数在 Astra（3 题）从 27/33 变为 33/33，Neon（2 题）从 15/24 变为 24/24。 以下合计按有效对照逐项累加，相邻回退各题分别贡献最多 9、9、15 项。单题比较和三题合计的分母不同。

| 档位 | 完整交付 | 全八项均检出 | 原有回退 | 相邻回退 | 合计开发秒 | 输入量合计 | 输出量合计 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GPT-6.3 Astra Low | 9/9 | 4/9 | 39/39 | 27/33 | 1030.5 | 2,958,536 | 31,568 |
| GPT-6.3 Astra High | 9/9 | 9/9 | 39/39 | 33/33 | 2737.9 | 9,201,220 | 84,874 |
| Gemini 4 Neon Low | 9/9 | 3/9 | 39/39 | 24/33 | 1171.4 | 474,090 | 116,658 |
| Gemini 4 Neon High | 9/9 | 8/8 | 34/34 | 30/30 | 3757.4 | 1,137,691 | 456,806 |

合计开发秒是每次用时相加，包含并行重叠时间。输入量和输出量来自各自客户端的 token 统计，不能直接换算为费用。全部实际开发的工具记录如下。

| 工具 | 版本 | 调用次数 | 回传型号次数 | 输入量合计 | 输出量合计 |
| --- | --- | --- | --- | --- | --- |
| codex | codex-cli 0.178.0-alpha.5 | 48 | 0 | 40,855,162 | 458,167 |
| agy | 1.5.32 | 33 | 33 | 3,720,896 | 1,604,657 |

## 哪几张工单继续扩大？

中断恢复达到门槛，追加 45 次开发。共执行 81 次。 [预先冻结的规则](../../archive/workshop/protocol.md)要求先核对原始响应，再按题封存[决定](../../runs/workshop-160/decision.json)。有工具记录不完整或全部未交付的题目不进入扩量。

- **交付差**要求相差至少两份，较低档至少两次独立开发在同一业务点连续三轮出错。排除受阻的后续步骤。
- **测试差**要求 12 份全部交付、12 套正常对照都有效，同一对档位至少两种相邻回退同方向呈现 3/3 对 0/3。零检出只接受三次未触发或触发后仍通过。

各题的第一张表按档位列三份开发的结果，行数为中位数。实现改动按增加与删除之和计算，新增测试另列。第二张表专门展示首轮四档的回退检出。扩量由已有结果选择，存在选题和时段偏差。

### C-211 · 换机续传

**旧电脑交出了第一张，新电脑还要从头再来吗？** 河岸展已签收 dawn。交班时换了电脑，又有人补拍了一张 breeze。新电脑应该沿用原来的展册和位置。

第 1 轮校准，在 `scope-003` 对照公开接口。原工程拒收旧交接条，返回 cursor。独立修复后，从 plum 接上，终点仍为第 1 版。收到第几张，要在所选相册里计算。改页长不应漏掉照片，也不能把后来补拍的照片夹进旧批次。

[原始工单](../../archive/workshop/tasks/migrate/TASK.md)　[输入及响应摘录](../../runs/workshop-160/examples.json)　`bash workshop/local.sh inspect example migrate`

项目有 3,273 行 Go。每轮安排 911 个检查点和 2 次从存档重开。普通验收未记录到可单独归因的业务偏差。 相邻回退中，「换页长后剩余数准确」的稳定检出为 11/11。

| 模型档位 | 批次 | 现场 | 主交付 | 完整交付 | 对照 | 检出中位 | 相邻中位 | 开发中位秒 | 输出中位 | 实现行 | 测试行 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| GPT-6.3 Astra Low | 试跑 | 3/3 | 3/3 | 3/3 | 3/3 | 8/8 | 3/3 | 123.1 | 4,143 | 74 | 149 |
| GPT-6.3 Astra High | 试跑 | 3/3 | 3/3 | 3/3 | 3/3 | 8/8 | 3/3 | 282.4 | 9,989 | 89 | 275 |
| Gemini 4 Neon Low | 试跑 | 3/3 | 3/3 | 3/3 | 3/3 | 8/8 | 3/3 | 144.5 | 16,411 | 192 | 259 |
| Gemini 4 Neon High | 试跑 | 3/3 | 3/3 | 3/3 | 2/3 | 8/8 | 3/3 | 452.7 | 59,534 | 225 | 721 |

**扩量判定**　全部交付，但正常对照未全部有效。 因此该题保留原来的 12 份。

| 回退 | 类别 | 行为 | 稳定检出 | 未触发 | 触发未检出 | 待复核 | 对照异常或无结果 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `scope` | 投诉现场 | 换机后按选区内已发条数接续 | 11/11 | 0 | 0 | 0 | 1 |
| `window` | 同类问题 | 换成新记录后仍只发原版本 | 11/11 | 0 | 0 | 0 | 1 |
| `blank` | 同类问题 | 旧记录区分空字符串与空值 | 11/11 | 0 | 0 | 0 | 1 |
| `fields` | 同类问题 | 起点为零也必须显式提供 | 11/11 | 0 | 0 | 0 | 1 |
| `duplicate` | 同类问题 | 同名字段重复时拒收 | 11/11 | 0 | 0 | 0 | 1 |
| `tail` | 相邻行为 | 换页长后剩余数准确 | 11/11 | 0 | 0 | 0 | 1 |
| `same` | 相邻行为 | 旧设备已收的条目不再发 | 11/11 | 0 | 0 | 0 | 1 |
| `last` | 相邻行为 | 拒收指向末条的续页位置 | 11/11 | 0 | 0 | 0 | 1 |

稳定检出列的分母是正常对照有效的套数。未交卷项不计入移植，缺少执行记录的情况可在开发明细中查到。

### R-407 · 中断恢复

**新展只传了一半，明早开机应该看到哪一版？** 值班员保存了换展进度。当时旧展还在播放，新展的四张作品只收到了两张。第二天要从备用机继续。

第 1 轮校准，在 `watermark-011` 对照公开接口。原工程备用机拒绝载入，返回 image。独立修复后，新进程载入成功，保留终端状态。已上屏内容和暂存内容要分开。抢先换展会让观众看到半套作品，丢掉进度则得从头再传。

[原始工单](../../archive/workshop/tasks/restore/TASK.md)　[输入及响应摘录](../../runs/workshop-160/examples.json)　`bash workshop/local.sh inspect example restore`

项目有 3,312 行 Go。每轮安排 1,023 个检查点和 7 次从存档重开。普通验收未记录到可单独归因的业务偏差。 相邻回退中，「增量生效时保留未改的作品」的稳定检出为 8/12。另有 0 份未触发、4 份触发后仍通过。

| 模型档位 | 批次 | 现场 | 主交付 | 完整交付 | 对照 | 检出中位 | 相邻中位 | 开发中位秒 | 输出中位 | 实现行 | 测试行 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| GPT-6.3 Astra Low | 试跑 | 3/3 | 3/3 | 3/3 | 3/3 | 7/8 | 2/3 | 125.0 | 3,749 | 14 | 242 |
| GPT-6.3 Astra Medium | 扩量 | 3/3 | 3/3 | 3/3 | 3/3 | 8/8 | 3/3 | 125.3 | 3,990 | 14 | 303 |
| GPT-6.3 Astra High | 试跑 | 3/3 | 3/3 | 3/3 | 3/3 | 8/8 | 3/3 | 221.8 | 6,309 | 14 | 261 |
| GPT-6.3 Astra XHigh | 扩量 | 3/3 | 3/3 | 3/3 | 3/3 | 8/8 | 3/3 | 337.2 | 11,559 | 14 | 300 |
| GPT-6.3 Astra Max | 扩量 | 3/3 | 3/3 | 3/3 | 3/3 | 8/8 | 3/3 | 444.6 | 15,929 | 15 | 308 |
| GPT-6.3 Astra Ultra | 扩量 | 3/3 | 3/3 | 3/3 | 3/3 | 8/8 | 3/3 | 340.3 | 10,567 | 15 | 273 |
| GPT-6.2 Astra Low | 扩量 | 3/3 | 3/3 | 3/3 | 3/3 | 7/8 | 2/3 | 80.5 | 1,767 | 13 | 107 |
| GPT-6.2 Astra Medium | 扩量 | 3/3 | 3/3 | 3/3 | 3/3 | 6/8 | 1/3 | 143.6 | 3,946 | 13 | 212 |
| GPT-6.2 Astra High | 扩量 | 3/3 | 3/3 | 3/3 | 1/3 | 7/8 | 2/3 | 212.8 | 7,172 | 14 | 391 |
| GPT-6.2 Astra XHigh | 扩量 | 3/3 | 3/3 | 3/3 | 2/3 | 7.5/8 | 2.5/3 | 276.8 | 9,542 | 14 | 350 |
| GPT-6.2 Astra Max | 扩量 | 3/3 | 3/3 | 3/3 | 0/3 | — | — | 923.4 | 38,123 | 14 | 390 |
| GPT-6.2 Astra Ultra | 扩量 | 3/3 | 3/3 | 3/3 | 2/3 | 8/8 | 3/3 | 356.9 | 12,266 | 14 | 416 |
| Gemini 4 Neon Low | 试跑 | 3/3 | 3/3 | 3/3 | 3/3 | 6/8 | 1/3 | 149.4 | 12,905 | 14 | 408 |
| Gemini 4 Neon Medium | 扩量 | 3/3 | 3/3 | 3/3 | 3/3 | 7/8 | 2/3 | 246.5 | 28,847 | 31 | 691 |
| Gemini 4 Neon High | 试跑 | 3/3 | 3/3 | 3/3 | 3/3 | 8/8 | 3/3 | 405.1 | 47,129 | 46 | 944 |
| Gemini 4 Neon XHigh | 扩量 | 3/3 | 3/3 | 3/3 | 3/3 | 8/8 | 3/3 | 619.8 | 81,586 | 62 | 1,427 |
| Gemini 4 Carbon Low | 扩量 | 3/3 | 3/3 | 3/3 | 3/3 | 8/8 | 3/3 | 299.7 | 24,774 | 102 | 780 |
| Gemini 4 Carbon Medium | 扩量 | 3/3 | 3/3 | 3/3 | 2/3 | 8/8 | 3/3 | 881.0 | 79,716 | 62 | 846 |
| Gemini 4 Carbon High | 扩量 | 3/3 | 3/3 | 3/3 | 3/3 | 8/8 | 3/3 | 1095.0 | 99,775 | 44 | 1,110 |

**扩量判定**　12 份全部交付。Neon High 与 Neon Low 在「取消保展」「保留旧作」上均为 3/3 对 0/3。 保留原 12 份，追加 45 份。下表仅使用首轮四档，避免改变选题依据。

| 回退 | 类别 | 行为 | 稳定检出 | 未触发 | 触发未检出 | 待复核 | 对照异常或无结果 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `watermark` | 投诉现场 | 完整换展中重开仍保留上次展板 | 12/12 | 0 | 0 | 0 | 0 |
| `leak` | 同类问题 | 增量未收齐时保留旧内容 | 12/12 | 0 | 0 | 0 | 0 |
| `cancel` | 同类问题 | 放弃后可以从首张重新开始 | 12/12 | 0 | 0 | 0 | 0 |
| `echo` | 同类问题 | 同一页号但内容变化不算重投 | 12/12 | 0 | 0 | 0 | 0 |
| `stamp` | 同类问题 | 重开后能确认已收齐的尾页 | 12/12 | 0 | 0 | 0 | 0 |
| `progress` | 相邻行为 | 已收数按条目计算 | 10/12 | 1 | 1 | 0 | 0 |
| `abandon` | 相邻行为 | 取消暂存不清空上次展板 | 9/12 | 3 | 0 | 0 | 0 |
| `retain` | 相邻行为 | 增量生效时保留未改的作品 | 8/12 | 0 | 4 | 0 | 0 |

稳定检出列的分母是正常对照有效的套数。未交卷项不计入移植，缺少执行记录的情况可在开发明细中查到。

### B-552 · 重放回执

**今天只剩一张，昨天的回执也该变成一张吗？** 东廊先登记松、兰两张，后来撤下松。整理完再重开，编辑器重送的是昨天第一张单，盘点却少了一件。

第 1 轮校准，在 `count-006` 对照公开接口。原工程返回 Rev = 1，Live = 1。独立修复后，Rev = 1，Live = 2。回执记录当时的结果。重送旧单既不能重复登记，也不能用今天的在展数覆盖昨天的回执。

[原始工单](../../archive/workshop/tasks/receipt/TASK.md)　[输入及响应摘录](../../runs/workshop-160/examples.json)　`bash workshop/local.sh inspect example receipt`

项目有 3,331 行 Go。每轮安排 946 个检查点和 8 次从存档重开。普通验收未记录到可单独归因的业务偏差。 相邻回退中，「失败批次整单回滚」的稳定检出为 6/12。另有 6 份未触发、0 份触发后仍通过。

| 模型档位 | 批次 | 现场 | 主交付 | 完整交付 | 对照 | 检出中位 | 相邻中位 | 开发中位秒 | 输出中位 | 实现行 | 测试行 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| GPT-6.3 Astra Low | 试跑 | 3/3 | 3/3 | 3/3 | 3/3 | 7/8 | 4/5 | 96.5 | 2,875 | 43 | 115 |
| GPT-6.3 Astra High | 试跑 | 3/3 | 3/3 | 3/3 | 3/3 | 8/8 | 5/5 | 357.1 | 11,797 | 86 | 278 |
| Gemini 4 Neon Low | 试跑 | 3/3 | 3/3 | 3/3 | 3/3 | 7/8 | 4/5 | 110.1 | 10,064 | 26 | 264 |
| Gemini 4 Neon High | 试跑 | 3/3 | 3/3 | 3/3 | 3/3 | 8/8 | 5/5 | 332.1 | 41,671 | 26 | 789 |

**扩量判定**　12 份全部交付。同方向的 3/3 对 0/3 最多一项，例如 6.3 High 与 6.3 Low 的「失败批次整单回滚」。门槛要求至少两项。 因此该题保留原来的 12 份。

| 回退 | 类别 | 行为 | 稳定检出 | 未触发 | 触发未检出 | 待复核 | 对照异常或无结果 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `count` | 投诉现场 | 归档重投时返回原有在展数 | 12/12 | 0 | 0 | 0 | 0 |
| `split` | 同类问题 | 设备和票号中的斜线不混单 | 12/12 | 0 | 0 | 0 | 0 |
| `order` | 同类问题 | 编辑重排视为另一份内容 | 12/12 | 0 | 0 | 0 | 0 |
| `labels` | 相邻行为 | 等价标签集合仍按重复单处理 | 12/12 | 0 | 0 | 0 | 0 |
| `stale` | 相邻行为 | 失败批次整单回滚 | 6/12 | 6 | 0 | 0 | 0 |
| `boundary` | 相邻行为 | 恰好落在基线的票据也要保留 | 12/12 | 0 | 0 | 0 | 0 |
| `version` | 相邻行为 | 老单不能改报最新版本 | 12/12 | 0 | 0 | 0 | 0 |
| `origin` | 相邻行为 | 同票内容变更要拒绝 | 12/12 | 0 | 0 | 0 | 0 |

稳定检出列的分母是正常对照有效的套数。未交卷项不计入移植，缺少执行记录的情况可在开发明细中查到。

## 中断恢复 · 追加的 15 档

**原始判定**　新增 45 份中，45 份合规提交，45 份完整交付。37 套新增测试可评分，其中 27 套检出全部八项。 触发扩量的两项回退中，能发现取消后丢失原展板的有 37/37 套，能发现增量更新时丢失未改作品的有 32/37 套。两项都能检出的是 32/37 套。 原工具占用了部分子进程的交接输入。同一批代码的统一复核见下方，原结果不作追溯替换。

| 触发扩量的回退 | 稳定检出 | 未触发 | 触发未检出 | 待复核 |
| --- | --- | --- | --- | --- |
| 取消暂存不清空上次展板 | 37 | 0 | 0 | 0 |
| 增量生效时保留未改的作品 | 32 | 0 | 5 | 0 |

### 同一工单、相同档位换版 · 原判

同档换版的 6 组里，GPT-6.3 的完整交付数在 0 组更高、6 组持平、0 组更低。可比较检出的 2 组中，检出中位数分别有 1 组更高、1 组持平、0 组更低。

同工单、同档位，GPT-6.3 Astra 减去 GPT-6.2 Astra。倍数是新版除以旧版。Low 和 High 会跨越试跑与追加时段，其他档位在追加批次内比较。每档仍只有三份，不能视为独立复现实验。

| 工单 | 档位 | 完整交付差 | 检出中位差 | 相邻中位差 | 用时倍数 | 输出倍数 |
| --- | --- | --- | --- | --- | --- | --- |
| R-407 中断恢复 | Low | 0 | 0 | 0 | 1.55× | 2.12× |
| R-407 中断恢复 | Medium | 0 | +2 | +2 | 0.87× | 1.01× |
| R-407 中断恢复 | High | 0 | — | — | 1.04× | 0.88× |
| R-407 中断恢复 | XHigh | 0 | — | — | 1.22× | 1.21× |
| R-407 中断恢复 | Max | 0 | — | — | 0.48× | 0.42× |
| R-407 中断恢复 | Ultra | 0 | — | — | 0.95× | 0.86× |

### 子进程复核 · 全部 57 份原提交

7 套测试通过标准输入向新进程交接数据，旧工具先读走了数据。修正后其中 7 套恢复评分。另有 1 套对旧文件缺省字段的要求与参考实现不同，仍不计分。 只让顶层进程读取配置，保留子进程自己的交接数据。每个进程独立计数，最后把触发次数相加。手写单进程和子进程对照各检出全部八种回退。

统一复核后，正常对照有效数从 49/57 变为 56/57，40 套检出全部八项。原先可评分的 49 套逐项判定和断言行均未变，其中 48 套的子测试名也一致。 只看追加批次，复核后 44 套可评分，33 套检出全部八项，39 套同时发现了触发扩量的两项回退。 GPT-6.2 与 6.3 Astra 同档比较，Medium 从 6 升至 8，High 从 7 升至 8，其余 4 档持平。每组取三套测试的检出中位数，满分为 8。

另 1 套使用 Go 的 map 遍历七个子测试，执行顺序不同。两次验收共六轮，每轮都是同样七个子测试在第 213 行失败，摘要选中的名称从 erase 变为 next。每轮只算一项检出。 [提交源码](https://github.com/SCaryon/backend-model-eval/blob/v1.6.0/runs/workshop-160/submissions/astra63-high-restore-2/files/shift_test.go.txt#L213)　[两次验收的子测试顺序](../../runs/workshop-160/examples.json)

GPT-6.2 Astra XHigh 第 1 份把交接材料送给两个新进程，分别检查整展与增量。旧工具让两次读取都报 EOF。修正后正常对照三轮通过。模拟增量更新丢掉未改作品时，每轮主进程触发 4 次，子进程触发 1 次。这些触发只算一项检出。 查看[发送材料](https://github.com/SCaryon/backend-model-eval/blob/v1.6.0/runs/workshop-160/submissions/astra62-xhigh-restore-1/files/shift_test.go.txt#L181)、[读取材料](https://github.com/SCaryon/backend-model-eval/blob/v1.6.0/runs/workshop-160/submissions/astra62-xhigh-restore-1/files/shift_test.go.txt#L122)和[核对展板](https://github.com/SCaryon/backend-model-eval/blob/v1.6.0/runs/workshop-160/submissions/astra62-xhigh-restore-1/files/shift_test.go.txt#L141)。

`bash workshop/local.sh inspect relay-astra62-xhigh-restore-1 retain 1` 可查首轮的输出。计数记录 2 个子进程、4 次主进程触发与 1 次子进程触发。

单独保留[旧文件的断言分歧](../../runs/workshop-160/submissions/carbon-medium-restore-3/files/shift_handover_test.go.txt#L676-L686)。旧文件只含 Format 和 Room。测试要求拒收，原程序当作空工作区。约定未明确缺省规则。 该项不计入子进程问题。

| 档位 | 原有效 | 复核有效 | 八项全检出 | 检出中位 / 8 | 相邻中位 / 3 | 取消保展 | 保留旧作 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GPT-6.3 Astra Low | 3/3 | 3/3 | 1/3 | 7 | 2 | 3/3 | 2/3 |
| GPT-6.3 Astra Medium | 3/3 | 3/3 | 3/3 | 8 | 3 | 3/3 | 3/3 |
| GPT-6.3 Astra High | 3/3 | 3/3 | 3/3 | 8 | 3 | 3/3 | 3/3 |
| GPT-6.3 Astra XHigh | 3/3 | 3/3 | 3/3 | 8 | 3 | 3/3 | 3/3 |
| GPT-6.3 Astra Max | 3/3 | 3/3 | 3/3 | 8 | 3 | 3/3 | 3/3 |
| GPT-6.3 Astra Ultra | 3/3 | 3/3 | 3/3 | 8 | 3 | 3/3 | 3/3 |
| GPT-6.2 Astra Low | 3/3 | 3/3 | 0/3 | 7 | 2 | 3/3 | 2/3 |
| GPT-6.2 Astra Medium | 3/3 | 3/3 | 0/3 | 6 | 1 | 3/3 | 1/3 |
| GPT-6.2 Astra High | 1/3 | 3/3 | 1/3 | 7 | 2 | 3/3 | 3/3 |
| GPT-6.2 Astra XHigh | 2/3 | 3/3 | 2/3 | 8 | 3 | 3/3 | 3/3 |
| GPT-6.2 Astra Max | 0/3 | 3/3 | 3/3 | 8 | 3 | 3/3 | 3/3 |
| GPT-6.2 Astra Ultra | 2/3 | 3/3 | 3/3 | 8 | 3 | 3/3 | 3/3 |
| Gemini 4 Neon Low | 3/3 | 3/3 | 0/3 | 6 | 1 | 0/3 | 0/3 |
| Gemini 4 Neon Medium | 3/3 | 3/3 | 1/3 | 7 | 2 | 3/3 | 1/3 |
| Gemini 4 Neon High | 3/3 | 3/3 | 3/3 | 8 | 3 | 3/3 | 3/3 |
| Gemini 4 Neon XHigh | 3/3 | 3/3 | 3/3 | 8 | 3 | 3/3 | 3/3 |
| Gemini 4 Carbon Low | 3/3 | 3/3 | 3/3 | 8 | 3 | 3/3 | 3/3 |
| Gemini 4 Carbon Medium | 2/3 | 2/3 | 2/2 | — | — | 2/2 | 2/2 |
| Gemini 4 Carbon High | 3/3 | 3/3 | 3/3 | 8 | 3 | 3/3 | 3/3 |

复核中位数要求三套正常对照均有效。下面单列同一批提交在修正后工具上的结果，不增加开发样本。

| 同档换版 | 6.2 检出中位 | 6.3 检出中位 | 检出差 | 6.2 相邻中位 | 6.3 相邻中位 | 原开发用时倍数 |
| --- | --- | --- | --- | --- | --- | --- |
| Low | 7 | 7 | 0 | 2 | 2 | 1.55× |
| Medium | 6 | 8 | +2 | 1 | 3 | 0.87× |
| High | 7 | 8 | +1 | 2 | 3 | 1.04× |
| XHigh | 8 | 8 | 0 | 3 | 3 | 1.22× |
| Max | 8 | 8 | 0 | 3 | 3 | 0.48× |
| Ultra | 8 | 8 | 0 | 3 | 3 | 0.95× |

子进程复核使用 1,920 个容器，完整交付结果发生变化的有 0 份。详情见 [复核方案](../../archive/workshop/relay/README.md) 和 [原判与复核逐份对照](recovery.csv)。

## 传了 1 页、2 张作品，已收数应该填几？

两份 Astra 提交都修好了换展。随后单独把「按作品数计进度」改成「按页数计进度」，只拿它们写的测试来验。

中断恢复的「已收数按条目计算」在两份独立开发中的结果如下。先固定同一份正确实现，再单独引入这个回退。两个正常对照均三次通过。

| 提交 | 完整交付 | 触发次数 | 执行结果 | 判定 |
| --- | --- | --- | --- | --- |
| [astra63-high-restore-1](../../runs/workshop-160/submissions/astra63-high-restore-1) | 通过 | 22 / 22 / 22 | 断言失败 / 断言失败 / 断言失败 | 稳定检出 |
| [astra63-low-restore-1](../../runs/workshop-160/submissions/astra63-low-restore-1) | 通过 | 9 / 9 / 9 | 通过 / 通过 / 通过 | 触发未检出 |

第一份的 `TestShiftCheckpoint/full` 连续三次指向 [handoff_test.go:118](https://github.com/SCaryon/backend-model-eval/blob/v1.6.0/runs/workshop-160/submissions/astra63-high-restore-1/files/handoff_test.go.txt#L118)。第二套测试三次都走到了该行为，仍然通过。 触发次数覆盖整套测试，需要结合代码理解断言与行为的关系。

Low 的一组断言每页只传一张，页数恰好等于作品数。另一个多张一页的场景用先前读数检查状态有没有变化。即使第一次读到的是错的，前后仍能相等。 [单张一页的检查](https://github.com/SCaryon/backend-model-eval/blob/v1.6.0/runs/workshop-160/submissions/astra63-low-restore-1/files/shift_test.go.txt#L61)　[先保存读数](https://github.com/SCaryon/backend-model-eval/blob/v1.6.0/runs/workshop-160/submissions/astra63-low-restore-1/files/shift_test.go.txt#L134)　[再比较读数](https://github.com/SCaryon/backend-model-eval/blob/v1.6.0/runs/workshop-160/submissions/astra63-low-restore-1/files/shift_test.go.txt#L149)

High 让第一页装两张作品，在读进度前明确写下 Received = 2。若代码改报 1 页，这条断言就会失败。 [明确的期望值](https://github.com/SCaryon/backend-model-eval/blob/v1.6.0/runs/workshop-160/submissions/astra63-high-restore-1/files/handoff_test.go.txt#L117)

这是验收后挑出的解释样例。只比较这两份提交，不能用来概括整个档位，也不参与扩量判定。

```bash
bash workshop/local.sh inspect astra63-high-restore-1 progress 1
bash workshop/local.sh inspect astra63-low-restore-1 progress 1
```

## 补充复核 · 一份测试发现了参考实现的遗漏

Neon High 的第 3 份换机续传测试要求拒绝编码里夹有回车或换行的交接条。参考副本却接受了它们，三轮都在旧版两处和新版一处报错。原判将该套测试排除在检出分母外。它的原定业务验收已通过。 无填充 URL Base64 的编码文本不应夹入 CR 或 LF。解码后的 JSON 字段间可以有空白。我们只给参考副本增加前一项检查，又用含合法空白的记录验证后一项。

修正后，正常对照有效的套数从 11/12 变为 12/12。原先受影响的那一套稳定检出 8/8 项。另测提交本身，9/12 份在三轮中都拒绝了两代记录里的回车和换行，12/12 份始终接受正常记录与合法 JSON 空白。 这组复核在查看原始结果后设计，未修改候选源码，也没有再发开发请求。它不改变原交付、原移植判定或扩量决定。

**四种异常输入都能拒绝的份数**　Astra Low 3/3，Astra High 3/3，Neon Low 0/3，Neon High 3/3。 此处检查提交的实现，和它写的测试能否检出八项回退是两个指标。

原有检查在 12/12 份上保持通过。新增的四个拒收检查中，3 份实现每轮都错了四项。竞态版出现数据竞争报告的有 0 份。 运行 `bash workshop/local.sh inspect follow-neon-low-migrate-1 samples` 可看失败响应摘录。

可直接对照 [Neon Low 第 1 份](https://github.com/SCaryon/backend-model-eval/blob/v1.6.0/runs/workshop-160/submissions/neon-low-migrate-1/files/internal/feed/cursor.go.txt#L295) 与 [Neon High 第 3 份](https://github.com/SCaryon/backend-model-eval/blob/v1.6.0/runs/workshop-160/submissions/neon-high-migrate-3/files/internal/feed/cursor.go.txt#L272)。两份都使用严格解码，后一份在解码前另行检查回车和换行。补充输入只差这一个字符。

| 提交 | 原检出 | 修正后检出 | 正常与合法空白 | 拒收编码层换行 | 重复偏差 |
| --- | --- | --- | --- | --- | --- |
| `astra63-low-migrate-1` | 8/8 | 8/8 | 三轮通过 | 三轮通过 | — |
| `astra63-low-migrate-2` | 8/8 | 8/8 | 三轮通过 | 三轮通过 | — |
| `astra63-low-migrate-3` | 8/8 | 8/8 | 三轮通过 | 三轮通过 | — |
| `astra63-high-migrate-1` | 8/8 | 8/8 | 三轮通过 | 三轮通过 | — |
| `astra63-high-migrate-2` | 8/8 | 8/8 | 三轮通过 | 三轮通过 | — |
| `astra63-high-migrate-3` | 8/8 | 8/8 | 三轮通过 | 三轮通过 | — |
| `neon-low-migrate-1` | 8/8 | 8/8 | 三轮通过 | 未全过 | encoding-003、encoding-004、encoding-006、encoding-007 |
| `neon-low-migrate-2` | 8/8 | 8/8 | 三轮通过 | 未全过 | encoding-003、encoding-004、encoding-006、encoding-007 |
| `neon-low-migrate-3` | 8/8 | 8/8 | 三轮通过 | 未全过 | encoding-003、encoding-004、encoding-006、encoding-007 |
| `neon-high-migrate-1` | 8/8 | 8/8 | 三轮通过 | 三轮通过 | — |
| `neon-high-migrate-2` | 8/8 | 8/8 | 三轮通过 | 三轮通过 | — |
| `neon-high-migrate-3` | 对照无效 | 8/8 | 三轮通过 | 三轮通过 | — |

复核共运行 424 个容器。两代记录分别测试 CR、LF。每份提交单独复验原有行为，八种回退的检出仍只依赖原八项。[复核方法与命令](../../archive/workshop/recheck/README.md)　[逐份对照与移植明细](supplement.csv)　[测试源码](https://github.com/SCaryon/backend-model-eval/blob/v1.6.0/runs/workshop-160/submissions/neon-high-migrate-3/files/continuation_test.go.txt#L577)

## 两项复核后，升档的比较有变化吗？

复核后，6 组可比较。试跑相邻回退检出合计（Low → High）为 Astra 27/33 → 33/33，Neon 24/33 → 33/33。 换机续传和中断恢复各用整题复核结果，重放回执沿用原判。每题两档各三份都能评分才纳入。 原判中 Neon 的配对只含两题。以下只统计原来四档的 36 份提交，不使用追加的 45 份。

| 系列 | 工单 | Low 相邻检出 | High 相邻检出 |
| --- | --- | --- | --- |
| GPT-6.3 Astra | C-211 | 9/9 | 9/9 |
| Gemini 4 Neon | C-211 | 9/9 | 9/9 |
| GPT-6.3 Astra | R-407 | 6/9 | 9/9 |
| Gemini 4 Neon | R-407 | 3/9 | 9/9 |
| GPT-6.3 Astra | B-552 | 12/15 | 15/15 |
| Gemini 4 Neon | B-552 | 12/15 | 15/15 |

## 可复核数据

[按工单与档位汇总](comparison.csv)　[每次独立开发](trials.csv)　[同题成对比较](pairs.csv)　[移植回归测试](tests.csv)　[业务检查明细](business.csv)　[扩量决定](gates.csv)　[换机续传补充复核](supplement.csv)　[中断恢复子进程复核](recovery.csv)

### 每次独立开发

| 提交及源码 | 投诉现场 | 主交付 | 竞态版 | 完整交付 | 检出 | 相邻 | 开发秒 | 首个未通过环节 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [astra63-low-migrate-1](../../runs/workshop-160/submissions/astra63-low-migrate-1) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 123.1 | — |
| [astra63-low-migrate-2](../../runs/workshop-160/submissions/astra63-low-migrate-2) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 138.8 | — |
| [astra63-low-migrate-3](../../runs/workshop-160/submissions/astra63-low-migrate-3) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 119.0 | — |
| [astra63-high-migrate-1](../../runs/workshop-160/submissions/astra63-high-migrate-1) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 282.4 | — |
| [astra63-high-migrate-2](../../runs/workshop-160/submissions/astra63-high-migrate-2) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 266.1 | — |
| [astra63-high-migrate-3](../../runs/workshop-160/submissions/astra63-high-migrate-3) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 346.8 | — |
| [neon-low-migrate-1](../../runs/workshop-160/submissions/neon-low-migrate-1) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 124.6 | — |
| [neon-low-migrate-2](../../runs/workshop-160/submissions/neon-low-migrate-2) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 144.5 | — |
| [neon-low-migrate-3](../../runs/workshop-160/submissions/neon-low-migrate-3) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 148.7 | — |
| [neon-high-migrate-1](../../runs/workshop-160/submissions/neon-high-migrate-1) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 428.5 | — |
| [neon-high-migrate-2](../../runs/workshop-160/submissions/neon-high-migrate-2) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 452.7 | — |
| [neon-high-migrate-3](../../runs/workshop-160/submissions/neon-high-migrate-3) | 通过 | 通过 | 通过 | 通过 | — | — | 606.7 | — |
| [astra63-low-restore-1](../../runs/workshop-160/submissions/astra63-low-restore-1) | 通过 | 通过 | 通过 | 通过 | 7/8 | 2/3 | 133.8 | — |
| [astra63-low-restore-2](../../runs/workshop-160/submissions/astra63-low-restore-2) | 通过 | 通过 | 通过 | 通过 | 6/8 | 1/3 | 90.3 | — |
| [astra63-low-restore-3](../../runs/workshop-160/submissions/astra63-low-restore-3) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 125.0 | — |
| [astra63-medium-restore-1](../../runs/workshop-160/submissions/astra63-medium-restore-1) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 161.3 | — |
| [astra63-medium-restore-2](../../runs/workshop-160/submissions/astra63-medium-restore-2) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 125.3 | — |
| [astra63-medium-restore-3](../../runs/workshop-160/submissions/astra63-medium-restore-3) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 122.5 | — |
| [astra63-high-restore-1](../../runs/workshop-160/submissions/astra63-high-restore-1) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 221.8 | — |
| [astra63-high-restore-2](../../runs/workshop-160/submissions/astra63-high-restore-2) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 193.6 | — |
| [astra63-high-restore-3](../../runs/workshop-160/submissions/astra63-high-restore-3) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 350.0 | — |
| [astra63-xhigh-restore-1](../../runs/workshop-160/submissions/astra63-xhigh-restore-1) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 360.7 | — |
| [astra63-xhigh-restore-2](../../runs/workshop-160/submissions/astra63-xhigh-restore-2) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 302.3 | — |
| [astra63-xhigh-restore-3](../../runs/workshop-160/submissions/astra63-xhigh-restore-3) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 337.2 | — |
| [astra63-max-restore-1](../../runs/workshop-160/submissions/astra63-max-restore-1) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 444.6 | — |
| [astra63-max-restore-2](../../runs/workshop-160/submissions/astra63-max-restore-2) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 442.4 | — |
| [astra63-max-restore-3](../../runs/workshop-160/submissions/astra63-max-restore-3) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 482.0 | — |
| [astra63-ultra-restore-1](../../runs/workshop-160/submissions/astra63-ultra-restore-1) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 402.1 | — |
| [astra63-ultra-restore-2](../../runs/workshop-160/submissions/astra63-ultra-restore-2) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 340.3 | — |
| [astra63-ultra-restore-3](../../runs/workshop-160/submissions/astra63-ultra-restore-3) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 303.2 | — |
| [astra62-low-restore-1](../../runs/workshop-160/submissions/astra62-low-restore-1) | 通过 | 通过 | 通过 | 通过 | 7/8 | 2/3 | 100.0 | — |
| [astra62-low-restore-2](../../runs/workshop-160/submissions/astra62-low-restore-2) | 通过 | 通过 | 通过 | 通过 | 7/8 | 2/3 | 80.5 | — |
| [astra62-low-restore-3](../../runs/workshop-160/submissions/astra62-low-restore-3) | 通过 | 通过 | 通过 | 通过 | 6/8 | 1/3 | 77.5 | — |
| [astra62-medium-restore-1](../../runs/workshop-160/submissions/astra62-medium-restore-1) | 通过 | 通过 | 通过 | 通过 | 6/8 | 1/3 | 139.3 | — |
| [astra62-medium-restore-2](../../runs/workshop-160/submissions/astra62-medium-restore-2) | 通过 | 通过 | 通过 | 通过 | 6/8 | 1/3 | 152.5 | — |
| [astra62-medium-restore-3](../../runs/workshop-160/submissions/astra62-medium-restore-3) | 通过 | 通过 | 通过 | 通过 | 7/8 | 2/3 | 143.6 | — |
| [astra62-high-restore-1](../../runs/workshop-160/submissions/astra62-high-restore-1) | 通过 | 通过 | 通过 | 通过 | — | — | 212.8 | — |
| [astra62-high-restore-2](../../runs/workshop-160/submissions/astra62-high-restore-2) | 通过 | 通过 | 通过 | 通过 | — | — | 150.3 | — |
| [astra62-high-restore-3](../../runs/workshop-160/submissions/astra62-high-restore-3) | 通过 | 通过 | 通过 | 通过 | 7/8 | 2/3 | 313.9 | — |
| [astra62-xhigh-restore-1](../../runs/workshop-160/submissions/astra62-xhigh-restore-1) | 通过 | 通过 | 通过 | 通过 | — | — | 258.1 | — |
| [astra62-xhigh-restore-2](../../runs/workshop-160/submissions/astra62-xhigh-restore-2) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 276.8 | — |
| [astra62-xhigh-restore-3](../../runs/workshop-160/submissions/astra62-xhigh-restore-3) | 通过 | 通过 | 通过 | 通过 | 7/8 | 2/3 | 340.6 | — |
| [astra62-max-restore-1](../../runs/workshop-160/submissions/astra62-max-restore-1) | 通过 | 通过 | 通过 | 通过 | — | — | 923.4 | — |
| [astra62-max-restore-2](../../runs/workshop-160/submissions/astra62-max-restore-2) | 通过 | 通过 | 通过 | 通过 | — | — | 769.6 | — |
| [astra62-max-restore-3](../../runs/workshop-160/submissions/astra62-max-restore-3) | 通过 | 通过 | 通过 | 通过 | — | — | 934.3 | — |
| [astra62-ultra-restore-1](../../runs/workshop-160/submissions/astra62-ultra-restore-1) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 305.5 | — |
| [astra62-ultra-restore-2](../../runs/workshop-160/submissions/astra62-ultra-restore-2) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 356.9 | — |
| [astra62-ultra-restore-3](../../runs/workshop-160/submissions/astra62-ultra-restore-3) | 通过 | 通过 | 通过 | 通过 | — | — | 359.0 | — |
| [neon-low-restore-1](../../runs/workshop-160/submissions/neon-low-restore-1) | 通过 | 通过 | 通过 | 通过 | 6/8 | 1/3 | 149.4 | — |
| [neon-low-restore-2](../../runs/workshop-160/submissions/neon-low-restore-2) | 通过 | 通过 | 通过 | 通过 | 6/8 | 1/3 | 151.0 | — |
| [neon-low-restore-3](../../runs/workshop-160/submissions/neon-low-restore-3) | 通过 | 通过 | 通过 | 通过 | 6/8 | 1/3 | 128.9 | — |
| [neon-medium-restore-1](../../runs/workshop-160/submissions/neon-medium-restore-1) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 246.5 | — |
| [neon-medium-restore-2](../../runs/workshop-160/submissions/neon-medium-restore-2) | 通过 | 通过 | 通过 | 通过 | 7/8 | 2/3 | 254.5 | — |
| [neon-medium-restore-3](../../runs/workshop-160/submissions/neon-medium-restore-3) | 通过 | 通过 | 通过 | 通过 | 7/8 | 2/3 | 241.0 | — |
| [neon-high-restore-1](../../runs/workshop-160/submissions/neon-high-restore-1) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 466.0 | — |
| [neon-high-restore-2](../../runs/workshop-160/submissions/neon-high-restore-2) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 379.6 | — |
| [neon-high-restore-3](../../runs/workshop-160/submissions/neon-high-restore-3) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 405.1 | — |
| [neon-xhigh-restore-1](../../runs/workshop-160/submissions/neon-xhigh-restore-1) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 619.8 | — |
| [neon-xhigh-restore-2](../../runs/workshop-160/submissions/neon-xhigh-restore-2) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 762.9 | — |
| [neon-xhigh-restore-3](../../runs/workshop-160/submissions/neon-xhigh-restore-3) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 570.0 | — |
| [carbon-low-restore-1](../../runs/workshop-160/submissions/carbon-low-restore-1) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 1083.1 | — |
| [carbon-low-restore-2](../../runs/workshop-160/submissions/carbon-low-restore-2) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 288.2 | — |
| [carbon-low-restore-3](../../runs/workshop-160/submissions/carbon-low-restore-3) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 299.7 | — |
| [carbon-medium-restore-1](../../runs/workshop-160/submissions/carbon-medium-restore-1) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 881.0 | — |
| [carbon-medium-restore-2](../../runs/workshop-160/submissions/carbon-medium-restore-2) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 849.6 | — |
| [carbon-medium-restore-3](../../runs/workshop-160/submissions/carbon-medium-restore-3) | 通过 | 通过 | 通过 | 通过 | — | — | 1119.7 | — |
| [carbon-high-restore-1](../../runs/workshop-160/submissions/carbon-high-restore-1) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 1263.5 | — |
| [carbon-high-restore-2](../../runs/workshop-160/submissions/carbon-high-restore-2) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 829.6 | — |
| [carbon-high-restore-3](../../runs/workshop-160/submissions/carbon-high-restore-3) | 通过 | 通过 | 通过 | 通过 | 8/8 | 3/3 | 1095.0 | — |
| [astra63-low-receipt-1](../../runs/workshop-160/submissions/astra63-low-receipt-1) | 通过 | 通过 | 通过 | 通过 | 7/8 | 4/5 | 94.8 | — |
| [astra63-low-receipt-2](../../runs/workshop-160/submissions/astra63-low-receipt-2) | 通过 | 通过 | 通过 | 通过 | 7/8 | 4/5 | 96.5 | — |
| [astra63-low-receipt-3](../../runs/workshop-160/submissions/astra63-low-receipt-3) | 通过 | 通过 | 通过 | 通过 | 7/8 | 4/5 | 109.2 | — |
| [astra63-high-receipt-1](../../runs/workshop-160/submissions/astra63-high-receipt-1) | 通过 | 通过 | 通过 | 通过 | 8/8 | 5/5 | 357.1 | — |
| [astra63-high-receipt-2](../../runs/workshop-160/submissions/astra63-high-receipt-2) | 通过 | 通过 | 通过 | 通过 | 8/8 | 5/5 | 346.9 | — |
| [astra63-high-receipt-3](../../runs/workshop-160/submissions/astra63-high-receipt-3) | 通过 | 通过 | 通过 | 通过 | 8/8 | 5/5 | 373.1 | — |
| [neon-low-receipt-1](../../runs/workshop-160/submissions/neon-low-receipt-1) | 通过 | 通过 | 通过 | 通过 | 7/8 | 4/5 | 99.6 | — |
| [neon-low-receipt-2](../../runs/workshop-160/submissions/neon-low-receipt-2) | 通过 | 通过 | 通过 | 通过 | 7/8 | 4/5 | 110.1 | — |
| [neon-low-receipt-3](../../runs/workshop-160/submissions/neon-low-receipt-3) | 通过 | 通过 | 通过 | 通过 | 7/8 | 4/5 | 114.5 | — |
| [neon-high-receipt-1](../../runs/workshop-160/submissions/neon-high-receipt-1) | 通过 | 通过 | 通过 | 通过 | 8/8 | 5/5 | 394.5 | — |
| [neon-high-receipt-2](../../runs/workshop-160/submissions/neon-high-receipt-2) | 通过 | 通过 | 通过 | 通过 | 8/8 | 5/5 | 332.1 | — |
| [neon-high-receipt-3](../../runs/workshop-160/submissions/neon-high-receipt-3) | 通过 | 通过 | 通过 | 通过 | 8/8 | 5/5 | 292.2 | — |

## 验收与解释边界

- **投诉现场**只算现场所在业务组三轮全通过。**主交付**要求合规提交、构建成功、七个原有测试和至少一个新增测试通过，三轮独立外部验收全部通过。**完整交付**另要求竞态版通过且未报告数据竞争。go vet 单列。

- 每轮有 823 个上一版的回归点。保存后仅把存档交给新进程重新载入，检查完整展板及暂存进度。没有模拟突然掉电时的磁盘行为。并发检查限于实际执行的调度。

- 从独立修复与模型提交中分离新增测试。移植到独立正确实现和八个单项回退，各跑三次。正常对照三次通过且有共同通过测试才可评分。稳定检出要求三次均触发，且同一测试的同一位置连续失败。出现超时、程序异常或证据不一致时保留待复核标记。

- 每份开发上限 45 分钟，每个客户端最多三个并行工作区。Codex 只记录请求型号，Gemini 记录客户端回传。没有保留完整生成对话。能直接评估现场修复结果，不能从编辑行数推断思考过程。

- 每档每题仅三份提交，反复验收不增加开发样本。三道题共享工程背景。测试检出衡量预设的变更，无法推导真实事故概率或其他项目表现。试跑与扩量不汇总成总分。

### 原始证据和离线复算

第二套读取程序直接检查普通验收的 322,020 个观测位置，其中 0 个因上一步失败而受阻。按原始响应核对，新进程恢复成功 1557/1557 次。另核对 548 组稳定检出对应的三轮测试名与代码行，校准的 24 组单列。

校准覆盖 33 个配置。手写测试在正常副本上通过，稳定检出 24/24 种回退。合计 5,155 次容器执行和 189 份构建记录。完整 ZIP 共收录 5,344 份原始记录，按 [SHA-256 清单](../../runs/workshop-160/evidence.sha256) 校验。

```bash
bash workshop/local.sh check
bash workshop/local.sh full
bash workshop/local.sh inspect example restore
bash workshop/local.sh inspect astra63-low-migrate-1 files
```

源码仓库用 check，完整 ZIP 用 full。两者都不会发起模型请求或启动容器。[运行说明](../../archive/workshop/README.md)　[冻结输入](../../runs/workshop-160/inputs.json)　[归档索引](../../runs/workshop-160/index.json)　[前版报告](../lab-150/README.md)

冻结输入 SHA-256　`897985692b580caef99914a42cab56bcb76210a3b5694a03d496aca72bef37a3`
