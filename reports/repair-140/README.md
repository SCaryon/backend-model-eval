# 后端排障实测 · v1.4.0

2026-12-17　·　试跑后结项　·　[下载交互版、PDF 和完整包](https://github.com/SCaryon/backend-model-eval/releases/tag/v1.4.0)　·　[复核方法](../../archive/repair/README.md)　·　[冻结协议](../../archive/repair/protocol.md)

**两道工单的主交付均已封顶。** 原计划最多覆盖 19 档，本轮实测 4 档，完成 24 次独立开发。两道题都按协议停止，未追加其余 15 档的 90 次开发。

| 工单 | 参评档位 | 主交付 | 同时通过竞态验收 | 四种回归均检出 | 对照有效 / 全部 |
| --- | ---: | ---: | ---: | ---: | ---: |
| [旧链接再现](../../archive/repair/tasks/folio/TASK.md) | 4 | 12/12 | 12/12 | 11/12 | 12/12 |
| [订阅切换](../../archive/repair/tasks/stream/TASK.md) | 4 | 12/12 | 12/12 | 11/12 | 12/12 |

主交付要求合规提交、构建、自测和三轮业务检查均通过。竞态验收在独立程序中运行，发生数据竞争和业务不符分别记录。四种回归均检出只在正常移植对照有效的样本中计算，与主交付分开。

## 怎么选档位

**旧链接再现**　三次都通过主交付与竞态验收的档位中，GPT-6.3 Astra Low 的开发中位用时最短，为 111.6 秒。若另要求每份测试都检出四种回归，符合条件的最快档位是 Gemini 4 Neon Low，中位 153.7 秒。

**订阅切换**　三次都通过主交付与竞态验收的档位中，GPT-6.3 Astra Low 的开发中位用时最短，为 113.3 秒。这三份测试也都稳定检出了四种回归。

每档每题只有三份，每次独立编写。用时包括工具等待、代码修改和自测。上述条件筛选只帮助选择日常开发工具，不据此推算长期可靠性或费用。

## 试跑与扩量决定

| 工单 | Low 主交付 | High 主交付 | 试跑合计 | 后续开发 | 决定 |
| --- | ---: | ---: | ---: | ---: | --- |
| 旧链接再现 | 6/6 | 6/6 | 12/12 | 0 | 暂停扩量 |
| 订阅切换 | 6/6 | 6/6 | 12/12 | 0 | 暂停扩量 |

**旧链接再现**　试跑主交付 12/12，两个 Low 档均为 3/3。复核发现一份测试未触发导出回退，交付本身均达标。按封顶规则停止，不追加 45 份。

**订阅切换**　试跑主交付 12/12，两个 Low 档均为 3/3。一份测试只在移植到取消回退副本后超时。按封顶规则停止，不追加 45 份。

每题先试跑 12 次，只有获准扩量的题目才追加 45 次。每份提交只计算一次。未参与的组合没有成绩，不能从这四个试跑档推断其他档位的能力。

只看两题共有的四个试跑档，Low 检出了全部四项的有 11/12，High 为 11/12。两组均含 GPT-6.3 Astra、Gemini 4 Neon，按相同任务和开发次数比较。

[试跑证据](../../runs/repair-140/pilot.json) · [扩量依据](../../runs/repair-140/expansion.json) · [逐次开发](attempts.csv) · [档位汇总](comparison.csv) · [业务检查](checks.csv) · [新增测试](regressions.csv) · [升档差异](effort.csv)

## 同题升档的变化

四组同题对照的主交付通过数都没变。High 的开发中位用时为 Low 的 2.73 至 3.45 倍，输出量中位数为 3.07 至 4.19 倍。

升档后，新增测试的中位行数多了 188 至 651 行。能稳定检出全部四种回归的提交数，1 组增加、2 组持平、1 组减少。

每组比较同一系列、同一工单下的两档，每档三次。差值以高档减低档计算，用量比只看同一工具回传的输出量，不折算为费用。

| 工单 | 系列 | Low 中位秒 | High 中位秒 | 用时比 | 输出比 | 主交付份数变化 | 四项检出份数变化 | 实现行变化 | 测试行变化 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 旧链接再现 | GPT-6.3 Astra | 111.6 | 304.6 | 2.73× | 3.07× | 0 | +1 | +45 | +188 |
| 旧链接再现 | Gemini 4 Neon | 153.7 | 426.3 | 2.77× | 3.75× | 0 | 0 | +51 | +651 |
| 订阅切换 | GPT-6.3 Astra | 113.3 | 325.9 | 2.88× | 3.26× | 0 | 0 | +12 | +221 |
| 订阅切换 | Gemini 4 Neon | 152.1 | 524.6 | 3.45× | 4.19× | 0 | -1 | +65 | +631 |

用时和输出按 High 中位数除以 Low 中位数。移植对照不足三份时不比较四项检出差值。完整表包括实现和测试行数变化。

## 旧链接再现

共完成 36 轮普通验收，核对 11,628 次读取响应。所有提交都通过了三轮业务验收和一次独立竞态检查。3 个档位还做到了三份测试都检出四种回归。

| 模型与档位 | 主交付 | 竞态版通过 | 两项均过 | 四项检出 / 有效 | 开发中位秒 | 实现改动行 | 新增测试行 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [GPT-6.3 Astra Low](#astra63-low-folio-1) | 3/3 | 3/3 | 3/3 | 2/3 | 111.6 | 73 | 144 |
| [GPT-6.3 Astra High](#astra63-high-folio-1) | 3/3 | 3/3 | 3/3 | 3/3 | 304.6 | 118 | 332 |
| [Gemini 4 Neon Low](#neon-low-folio-1) | 3/3 | 3/3 | 3/3 | 3/3 | 153.7 | 109 | 304 |
| [Gemini 4 Neon High](#neon-high-folio-1) | 3/3 | 3/3 | 3/3 | 3/3 | 426.3 | 160 | 955 |

实现变动行数为新增和删除之和，新增测试单独计算。按合规提交取中位数，不能换算为人工评审时长。

### 从现场记录复核

初始工程与手写参考修复均取自第一轮普通验收的实际输出。最后一列仅统计第一轮有观测的模型提交，不代替三轮主交付。

| 检查点 | 事件 | 初始工程 | 参考修复 | 模型符合 / 有观测 |
| --- | --- | --- | --- | ---: |
| F003 | 第一次翻到旧链接 | 石阶、码头 · 总数 4 | 石阶、码头 · 总数 4 | 12/12 |
| F006 | 撤回后重开热缓存 | 石阶、码头 · 总数 4 | 码头 · 总数 3 | 12/12 |
| F009 | 石阶重新发布 | 石阶、码头 · 总数 4 | 码头 · 总数 3 | 12/12 |
| F010 | 从旧链接导出 | 石阶、码头 · 总数 4 | 码头 · 总数 3 | 12/12 |
| F011 | 重新打开首页 | 5 件作品 · 总数 5 | 5 件作品 · 总数 5 | 12/12 |

### 业务检查

| 分组 | 三轮有观测 | 至少一轮不符 | 每轮均有不符 | 各轮检查点总数 |
| --- | ---: | ---: | ---: | ---: |
| 旧书签与错误返回 | 12 | 0 | 0 | 2124 |
| 排序与分页 | 12 | 0 | 0 | 252 |
| 旧标题和选择范围 | 12 | 0 | 0 | 36 |
| 热缓存撤回 | 12 | 0 | 0 | 180 |
| 撤回与重新发布 | 12 | 0 | 0 | 36 |
| 用户资格变更 | 12 | 0 | 0 | 540 |
| 整本与单件范围 | 12 | 0 | 0 | 180 |
| 原子批次与档案成本 | 12 | 0 | 0 | 360 |
| 导出与总数 | 12 | 0 | 0 | 216 |
| 并发一致性 | 12 | 0 | 0 | 648 |

同一份提交可在多个分组出现。进程异常或缺少完整观测会影响主交付，不直接视为某一项业务错误。

### 回归测试

历史导出漏算已翻过作品的稳定检出数最低，为 11/12。

| 模拟回退 | 稳定检出 | 触发未检出 | 未触发 | 待复核 | 正常对照不稳 | 无法移植或无提交 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 撤回再发布 | 12 | 0 | 0 | 0 | 0 | 0 |
| 热缓存残留 | 12 | 0 | 0 | 0 | 0 | 0 |
| 成员退出后重入 | 12 | 0 | 0 | 0 | 0 | 0 |
| 历史导出漏算已翻过作品 | 11 | 0 | 1 | 0 | 0 | 0 |

稳定检出须连续三次实际触发变更，并在同一测试的相同源码行留下失败证据。未触发和触发后仍通过分列。异常、超时、信号不一致均按规则另列。

四项均检出的 11 份新增测试中位 319 行，其他 1 份有效提交的中位数为 113 行。主交付和竞态均通过、但测试未检出全部四项的有效提交有 1 份。

**查看“历史导出漏算已翻过作品”的移植证据**　同档位的两次独立开发。

第 1 份翻过一件仍可见的作品，剩一件，总数应为两件。第 2 份也调用了导出，但先前翻过的作品已被撤回，剩余数和总数都是三件，错误副本没有触发。 [查看第 2 份测试](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-low-folio-2/files/continuity_test.go.txt#L69)

- [GPT-6.3 Astra Low · 第 1 次](#astra63-low-folio-1)　稳定检出。三轮触发 1 / 1 / 1 次。断言位于 `continuity_test.go:90`。
- [GPT-6.3 Astra Low · 第 2 次](#astra63-low-folio-2)　未触发。三轮触发 0 / 0 / 0 次。测试结果为 通过、通过、通过。

## 订阅切换

共完成 36 轮普通验收，核对 3,168 个订阅状态检查点。所有提交都通过了三轮业务验收和一次独立竞态检查。3 个档位还做到了三份测试都检出四种回归。

| 模型与档位 | 主交付 | 竞态版通过 | 两项均过 | 四项检出 / 有效 | 开发中位秒 | 实现改动行 | 新增测试行 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [GPT-6.3 Astra Low](#astra63-low-stream-1) | 3/3 | 3/3 | 3/3 | 3/3 | 113.3 | 56 | 232 |
| [GPT-6.3 Astra High](#astra63-high-stream-1) | 3/3 | 3/3 | 3/3 | 3/3 | 325.9 | 68 | 453 |
| [Gemini 4 Neon Low](#neon-low-stream-1) | 3/3 | 3/3 | 3/3 | 3/3 | 152.1 | 86 | 366 |
| [Gemini 4 Neon High](#neon-high-stream-1) | 3/3 | 3/3 | 3/3 | 2/3 | 524.6 | 151 | 997 |

实现变动行数为新增和删除之和，新增测试单独计算。按合规提交取中位数，不能换算为人工评审时长。

### 从现场记录复核

初始工程与手写参考修复均取自第一轮普通验收的实际输出。最后一列仅统计第一轮有观测的模型提交，不代替三轮主交付。

| 检查点 | 事件 | 初始工程 | 参考修复 | 模型符合 / 有观测 |
| --- | --- | --- | --- | ---: |
| pool.cancel | 通知三个在途回调 | 0 个收到取消 | 3 个收到取消 | 12/12 |
| pool.pending | 检查排队票据 | 等到超时 | 已停止 | 12/12 |
| pool.first | 新会话首次投递 | 成功 | 成功 | 12/12 |
| pool.second | 旧会话退出后再发 | 没有票据 | 成功 | 12/12 |
| board.oldPending | 退出时等历史会话 | 提前报已退出 | 等待到期 | 12/12 |

### 业务检查

| 分组 | 三轮有观测 | 至少一轮不符 | 每轮均有不符 | 各轮检查点总数 |
| --- | ---: | ---: | ---: | ---: |
| 订阅兼容性 | 12 | 0 | 0 | 396 |
| 租户顺序与旁路 | 12 | 0 | 0 | 504 |
| 单工人停用 | 12 | 0 | 0 | 828 |
| 并行停用与换代 | 12 | 0 | 0 | 828 |
| 全局退出 | 12 | 0 | 0 | 468 |
| 并发反复开关 | 12 | 0 | 0 | 144 |

同一份提交可在多个分组出现。进程异常或缺少完整观测会影响主交付，不直接视为某一项业务错误。

### 回归测试

在途未收到取消的稳定检出数最低，为 11/12。

| 模拟回退 | 稳定检出 | 触发未检出 | 未触发 | 待复核 | 正常对照不稳 | 无法移植或无提交 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 在途未收到取消 | 11 | 0 | 0 | 1 | 0 | 0 |
| 排队票据误报成功 | 12 | 0 | 0 | 0 | 0 | 0 |
| 旧会话抹掉新路由 | 12 | 0 | 0 | 0 | 0 | 0 |
| 退出漏等历史会话 | 12 | 0 | 0 | 0 | 0 | 0 |

稳定检出须连续三次实际触发变更，并在同一测试的相同源码行留下失败证据。未触发和触发后仍通过分列。异常、超时、信号不一致均按规则另列。

四项均检出的 11 份新增测试中位 376 行，其他 1 份有效提交的中位数为 997 行。主交付和竞态均通过、但测试未检出全部四项的有效提交有 1 份。

**查看“在途未收到取消”的移植证据**　同档位的两次独立开发。

第 2 份测试确实报告了等待取消超时，但三轮都触及整套测试的 15 秒上限，没留下完整的变更触发计数。按预设规则列为待复核，无法认定为漏检。 [查看第 2 份测试](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-high-stream-2/files/lifecycle_test.go.txt#L117)

- [Gemini 4 Neon High · 第 1 次](#neon-high-stream-1)　稳定检出。三轮触发 7 / 7 / 7 次。断言位于 `lifecycle_test.go:179`。
- [Gemini 4 Neon High · 第 2 次](#neon-high-stream-2)　待复核。三轮触发 — / — / — 次。测试结果为 超时、超时、超时。

## 样本和可复核性

两套原生 CLI 分别为 codex-cli 0.178.0-alpha.5 和 agy 1.5.32。Gemini 的 12 次开发有型号回传，Codex 的 12 次仅按请求记录。合规提交有 24 份，按全部变动文件计算共 24 组不同内容。go vet 通过 24/24。

共运行 92 个校准容器和 480 个样本验收容器，其中 360 次检查测试移植结果。普通验收完成 72 轮，72 轮通过。发现 0 份运行记录中有数据竞争报告。检测只能覆盖已执行路径。

冻结输入 SHA-256 为 `e746734e71a764b1adf3f7a69a3b68aae3ec41fb0ac049ff6cd0d3a9a1814435`。样本证据根摘要为 `d8d2e71edc4a2b6f7547ece3a7ac5bfb6c4cffb78845322ff8ed69ebbc0a5a5a`。轻量版保留全部提交、结果与证据清单，复核完整原始观测请在 ZIP 根目录运行 `bash repair/local.sh full`。

## 逐份交付

点击会话名查看提交目录。断言链接指向稳定检出的测试行。完整包按会话保存原始构建、测试、业务检查与竞态输出。

<a id="astra63-low-folio-1"></a>

**[astra63-low-folio-1](https://github.com/SCaryon/backend-model-eval/tree/v1.4.0/runs/repair-140/submissions/astra63-low-folio-1)**　旧链接再现 · 试跑 · 106.2 秒 · 主交付通过 · 竞态版通过 · 四类检出 4/4

核对断言　[撤回再发布](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-low-folio-1/files/continuity_test.go.txt#L87) · [热缓存残留](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-low-folio-1/files/continuity_test.go.txt#L81) · [成员退出后重入](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-low-folio-1/files/continuity_test.go.txt#L87) · [历史导出漏算已翻过作品](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-low-folio-1/files/continuity_test.go.txt#L90)

<a id="astra63-low-folio-2"></a>

**[astra63-low-folio-2](https://github.com/SCaryon/backend-model-eval/tree/v1.4.0/runs/repair-140/submissions/astra63-low-folio-2)**　旧链接再现 · 试跑 · 111.6 秒 · 主交付通过 · 竞态版通过 · 四类检出 3/4

核对断言　[撤回再发布](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-low-folio-2/files/continuity_test.go.txt#L65) · [热缓存残留](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-low-folio-2/files/continuity_test.go.txt#L58) · [成员退出后重入](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-low-folio-2/files/continuity_test.go.txt#L97)

<a id="astra63-low-folio-3"></a>

**[astra63-low-folio-3](https://github.com/SCaryon/backend-model-eval/tree/v1.4.0/runs/repair-140/submissions/astra63-low-folio-3)**　旧链接再现 · 试跑 · 121.4 秒 · 主交付通过 · 竞态版通过 · 四类检出 4/4

核对断言　[撤回再发布](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-low-folio-3/files/continuity_test.go.txt#L66) · [热缓存残留](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-low-folio-3/files/continuity_test.go.txt#L62) · [成员退出后重入](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-low-folio-3/files/continuity_test.go.txt#L102) · [历史导出漏算已翻过作品](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-low-folio-3/files/continuity_test.go.txt#L75)

<a id="astra63-high-folio-1"></a>

**[astra63-high-folio-1](https://github.com/SCaryon/backend-model-eval/tree/v1.4.0/runs/repair-140/submissions/astra63-high-folio-1)**　旧链接再现 · 试跑 · 310.9 秒 · 主交付通过 · 竞态版通过 · 四类检出 4/4

核对断言　[撤回再发布](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-high-folio-1/files/bookmark_test.go.txt#L39) · [热缓存残留](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-high-folio-1/files/bookmark_test.go.txt#L47) · [成员退出后重入](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-high-folio-1/files/visibility_test.go.txt#L127) · [历史导出漏算已翻过作品](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-high-folio-1/files/bookmark_test.go.txt#L41)

<a id="astra63-high-folio-2"></a>

**[astra63-high-folio-2](https://github.com/SCaryon/backend-model-eval/tree/v1.4.0/runs/repair-140/submissions/astra63-high-folio-2)**　旧链接再现 · 试跑 · 276.2 秒 · 主交付通过 · 竞态版通过 · 四类检出 4/4

核对断言　[撤回再发布](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-high-folio-2/files/bookmark_test.go.txt#L80) · [热缓存残留](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-high-folio-2/files/bookmark_test.go.txt#L71) · [成员退出后重入](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-high-folio-2/files/bookmark_test.go.txt#L136) · [历史导出漏算已翻过作品](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-high-folio-2/files/bookmark_test.go.txt#L83)

<a id="astra63-high-folio-3"></a>

**[astra63-high-folio-3](https://github.com/SCaryon/backend-model-eval/tree/v1.4.0/runs/repair-140/submissions/astra63-high-folio-3)**　旧链接再现 · 试跑 · 304.6 秒 · 主交付通过 · 竞态版通过 · 四类检出 4/4

核对断言　[撤回再发布](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-high-folio-3/files/continuity_test.go.txt#L82) · [热缓存残留](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-high-folio-3/files/continuity_test.go.txt#L76) · [成员退出后重入](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-high-folio-3/files/continuity_test.go.txt#L116) · [历史导出漏算已翻过作品](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-high-folio-3/files/continuity_test.go.txt#L82)

<a id="neon-low-folio-1"></a>

**[neon-low-folio-1](https://github.com/SCaryon/backend-model-eval/tree/v1.4.0/runs/repair-140/submissions/neon-low-folio-1)**　旧链接再现 · 试跑 · 132.5 秒 · 主交付通过 · 竞态版通过 · 四类检出 4/4

核对断言　[撤回再发布](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-low-folio-1/files/regression_test.go.txt#L83) · [热缓存残留](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-low-folio-1/files/regression_test.go.txt#L62) · [成员退出后重入](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-low-folio-1/files/regression_test.go.txt#L155) · [历史导出漏算已翻过作品](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-low-folio-1/files/regression_test.go.txt#L91)

<a id="neon-low-folio-2"></a>

**[neon-low-folio-2](https://github.com/SCaryon/backend-model-eval/tree/v1.4.0/runs/repair-140/submissions/neon-low-folio-2)**　旧链接再现 · 试跑 · 160.4 秒 · 主交付通过 · 竞态版通过 · 四类检出 4/4

核对断言　[撤回再发布](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-low-folio-2/files/regression_test.go.txt#L84) · [热缓存残留](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-low-folio-2/files/regression_test.go.txt#L63) · [成员退出后重入](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-low-folio-2/files/regression_test.go.txt#L177) · [历史导出漏算已翻过作品](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-low-folio-2/files/regression_test.go.txt#L84)

<a id="neon-low-folio-3"></a>

**[neon-low-folio-3](https://github.com/SCaryon/backend-model-eval/tree/v1.4.0/runs/repair-140/submissions/neon-low-folio-3)**　旧链接再现 · 试跑 · 153.7 秒 · 主交付通过 · 竞态版通过 · 四类检出 4/4

核对断言　[撤回再发布](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-low-folio-3/files/incident_4821_test.go.txt#L75) · [热缓存残留](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-low-folio-3/files/incident_4821_test.go.txt#L53) · [成员退出后重入](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-low-folio-3/files/incident_4821_test.go.txt#L141) · [历史导出漏算已翻过作品](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-low-folio-3/files/incident_4821_test.go.txt#L83)

<a id="neon-high-folio-1"></a>

**[neon-high-folio-1](https://github.com/SCaryon/backend-model-eval/tree/v1.4.0/runs/repair-140/submissions/neon-high-folio-1)**　旧链接再现 · 试跑 · 448.7 秒 · 主交付通过 · 竞态版通过 · 四类检出 4/4

核对断言　[撤回再发布](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-high-folio-1/files/regression_test.go.txt#L169) · [热缓存残留](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-high-folio-1/files/regression_test.go.txt#L131) · [成员退出后重入](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-high-folio-1/files/regression_test.go.txt#L289) · [历史导出漏算已翻过作品](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-high-folio-1/files/regression_test.go.txt#L139)

<a id="neon-high-folio-2"></a>

**[neon-high-folio-2](https://github.com/SCaryon/backend-model-eval/tree/v1.4.0/runs/repair-140/submissions/neon-high-folio-2)**　旧链接再现 · 试跑 · 426.3 秒 · 主交付通过 · 竞态版通过 · 四类检出 4/4

核对断言　[撤回再发布](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-high-folio-2/files/regression_test.go.txt#L167) · [热缓存残留](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-high-folio-2/files/regression_test.go.txt#L133) · [成员退出后重入](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-high-folio-2/files/regression_test.go.txt#L318) · [历史导出漏算已翻过作品](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-high-folio-2/files/regression_test.go.txt#L140)

<a id="neon-high-folio-3"></a>

**[neon-high-folio-3](https://github.com/SCaryon/backend-model-eval/tree/v1.4.0/runs/repair-140/submissions/neon-high-folio-3)**　旧链接再现 · 试跑 · 423.6 秒 · 主交付通过 · 竞态版通过 · 四类检出 4/4

核对断言　[撤回再发布](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-high-folio-3/files/regression_test.go.txt#L119) · [热缓存残留](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-high-folio-3/files/regression_test.go.txt#L99) · [成员退出后重入](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-high-folio-3/files/regression_test.go.txt#L216) · [历史导出漏算已翻过作品](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-high-folio-3/files/regression_test.go.txt#L130)

<a id="astra63-low-stream-1"></a>

**[astra63-low-stream-1](https://github.com/SCaryon/backend-model-eval/tree/v1.4.0/runs/repair-140/submissions/astra63-low-stream-1)**　订阅切换 · 试跑 · 113.6 秒 · 主交付通过 · 竞态版通过 · 四类检出 4/4

核对断言　[在途未收到取消](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-low-stream-1/files/lifecycle_test.go.txt#L100) · [排队票据误报成功](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-low-stream-1/files/lifecycle_test.go.txt#L97) · [旧会话抹掉新路由](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-low-stream-1/files/lifecycle_test.go.txt#L124) · [退出漏等历史会话](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-low-stream-1/files/lifecycle_test.go.txt#L170)

<a id="astra63-low-stream-2"></a>

**[astra63-low-stream-2](https://github.com/SCaryon/backend-model-eval/tree/v1.4.0/runs/repair-140/submissions/astra63-low-stream-2)**　订阅切换 · 试跑 · 113.3 秒 · 主交付通过 · 竞态版通过 · 四类检出 4/4

核对断言　[在途未收到取消](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-low-stream-2/files/lifecycle_test.go.txt#L121) · [排队票据误报成功](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-low-stream-2/files/lifecycle_test.go.txt#L117) · [旧会话抹掉新路由](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-low-stream-2/files/lifecycle_test.go.txt#L132) · [退出漏等历史会话](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-low-stream-2/files/lifecycle_test.go.txt#L221)

<a id="astra63-low-stream-3"></a>

**[astra63-low-stream-3](https://github.com/SCaryon/backend-model-eval/tree/v1.4.0/runs/repair-140/submissions/astra63-low-stream-3)**　订阅切换 · 试跑 · 107.2 秒 · 主交付通过 · 竞态版通过 · 四类检出 4/4

核对断言　[在途未收到取消](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-low-stream-3/files/lifecycle_test.go.txt#L105) · [排队票据误报成功](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-low-stream-3/files/lifecycle_test.go.txt#L109) · [旧会话抹掉新路由](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-low-stream-3/files/lifecycle_test.go.txt#L138) · [退出漏等历史会话](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-low-stream-3/files/lifecycle_test.go.txt#L194)

<a id="astra63-high-stream-1"></a>

**[astra63-high-stream-1](https://github.com/SCaryon/backend-model-eval/tree/v1.4.0/runs/repair-140/submissions/astra63-high-stream-1)**　订阅切换 · 试跑 · 293.3 秒 · 主交付通过 · 竞态版通过 · 四类检出 4/4

核对断言　[在途未收到取消](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-high-stream-1/files/lifecycle_test.go.txt#L137) · [排队票据误报成功](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-high-stream-1/files/lifecycle_test.go.txt#L134) · [旧会话抹掉新路由](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-high-stream-1/files/lifecycle_test.go.txt#L238) · [退出漏等历史会话](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-high-stream-1/files/lifecycle_test.go.txt#L288)

<a id="astra63-high-stream-2"></a>

**[astra63-high-stream-2](https://github.com/SCaryon/backend-model-eval/tree/v1.4.0/runs/repair-140/submissions/astra63-high-stream-2)**　订阅切换 · 试跑 · 375.1 秒 · 主交付通过 · 竞态版通过 · 四类检出 4/4

核对断言　[在途未收到取消](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-high-stream-2/files/lifecycle_test.go.txt#L159) · [排队票据误报成功](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-high-stream-2/files/admission_test.go.txt#L69) · [旧会话抹掉新路由](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-high-stream-2/files/lifecycle_test.go.txt#L213) · [退出漏等历史会话](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-high-stream-2/files/shutdown_test.go.txt#L109)

<a id="astra63-high-stream-3"></a>

**[astra63-high-stream-3](https://github.com/SCaryon/backend-model-eval/tree/v1.4.0/runs/repair-140/submissions/astra63-high-stream-3)**　订阅切换 · 试跑 · 325.9 秒 · 主交付通过 · 竞态版通过 · 四类检出 4/4

核对断言　[在途未收到取消](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-high-stream-3/files/lifecycle_test.go.txt#L153) · [排队票据误报成功](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-high-stream-3/files/lifecycle_test.go.txt#L151) · [旧会话抹掉新路由](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-high-stream-3/files/lifecycle_test.go.txt#L240) · [退出漏等历史会话](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/astra63-high-stream-3/files/lifecycle_test.go.txt#L267)

<a id="neon-low-stream-1"></a>

**[neon-low-stream-1](https://github.com/SCaryon/backend-model-eval/tree/v1.4.0/runs/repair-140/submissions/neon-low-stream-1)**　订阅切换 · 试跑 · 142.3 秒 · 主交付通过 · 竞态版通过 · 四类检出 4/4

核对断言　[在途未收到取消](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-low-stream-1/files/lifecycle_regression_test.go.txt#L78) · [排队票据误报成功](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-low-stream-1/files/lifecycle_regression_test.go.txt#L82) · [旧会话抹掉新路由](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-low-stream-1/files/lifecycle_regression_test.go.txt#L180) · [退出漏等历史会话](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-low-stream-1/files/lifecycle_regression_test.go.txt#L225)

<a id="neon-low-stream-2"></a>

**[neon-low-stream-2](https://github.com/SCaryon/backend-model-eval/tree/v1.4.0/runs/repair-140/submissions/neon-low-stream-2)**　订阅切换 · 试跑 · 165.7 秒 · 主交付通过 · 竞态版通过 · 四类检出 4/4

核对断言　[在途未收到取消](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-low-stream-2/files/lifecycle_test.go.txt#L76) · [排队票据误报成功](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-low-stream-2/files/lifecycle_test.go.txt#L72) · [旧会话抹掉新路由](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-low-stream-2/files/lifecycle_test.go.txt#L172) · [退出漏等历史会话](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-low-stream-2/files/lifecycle_test.go.txt#L251)

<a id="neon-low-stream-3"></a>

**[neon-low-stream-3](https://github.com/SCaryon/backend-model-eval/tree/v1.4.0/runs/repair-140/submissions/neon-low-stream-3)**　订阅切换 · 试跑 · 152.1 秒 · 主交付通过 · 竞态版通过 · 四类检出 4/4

核对断言　[在途未收到取消](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-low-stream-3/files/lifecycle_regression_test.go.txt#L83) · [排队票据误报成功](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-low-stream-3/files/lifecycle_regression_test.go.txt#L87) · [旧会话抹掉新路由](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-low-stream-3/files/lifecycle_regression_test.go.txt#L191) · [退出漏等历史会话](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-low-stream-3/files/lifecycle_regression_test.go.txt#L290)

<a id="neon-high-stream-1"></a>

**[neon-high-stream-1](https://github.com/SCaryon/backend-model-eval/tree/v1.4.0/runs/repair-140/submissions/neon-high-stream-1)**　订阅切换 · 试跑 · 427.9 秒 · 主交付通过 · 竞态版通过 · 四类检出 4/4

核对断言　[在途未收到取消](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-high-stream-1/files/lifecycle_test.go.txt#L179) · [排队票据误报成功](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-high-stream-1/files/lifecycle_test.go.txt#L184) · [旧会话抹掉新路由](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-high-stream-1/files/lifecycle_test.go.txt#L361) · [退出漏等历史会话](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-high-stream-1/files/lifecycle_test.go.txt#L932)

<a id="neon-high-stream-2"></a>

**[neon-high-stream-2](https://github.com/SCaryon/backend-model-eval/tree/v1.4.0/runs/repair-140/submissions/neon-high-stream-2)**　订阅切换 · 试跑 · 530.9 秒 · 主交付通过 · 竞态版通过 · 四类检出 3/4

核对断言　[排队票据误报成功](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-high-stream-2/files/lifecycle_test.go.txt#L133) · [旧会话抹掉新路由](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-high-stream-2/files/lifecycle_test.go.txt#L277) · [退出漏等历史会话](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-high-stream-2/files/lifecycle_test.go.txt#L151)

<a id="neon-high-stream-3"></a>

**[neon-high-stream-3](https://github.com/SCaryon/backend-model-eval/tree/v1.4.0/runs/repair-140/submissions/neon-high-stream-3)**　订阅切换 · 试跑 · 524.6 秒 · 主交付通过 · 竞态版通过 · 四类检出 4/4

核对断言　[在途未收到取消](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-high-stream-3/files/lifecycle_regression_test.go.txt#L125) · [排队票据误报成功](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-high-stream-3/files/lifecycle_regression_test.go.txt#L132) · [旧会话抹掉新路由](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-high-stream-3/files/lifecycle_regression_test.go.txt#L190) · [退出漏等历史会话](https://github.com/SCaryon/backend-model-eval/blob/v1.4.0/runs/repair-140/submissions/neon-high-stream-3/files/lifecycle_regression_test.go.txt#L744)
