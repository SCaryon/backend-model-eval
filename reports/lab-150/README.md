# 离线交付台 · 四档模型排障试跑

v1.5.0 ｜ 2026-12-17 ｜ 本地合成工程，真实模型开发与验收 ｜ [返回项目](../../README.md)

[下载离线交互报告](https://github.com/SCaryon/backend-model-eval/releases/download/v1.5.0/dashboard-v1.5.0.html)　[下载印刷版](https://github.com/SCaryon/backend-model-eval/releases/download/v1.5.0/benchmark-v1.5.0.pdf)　[完整证据包](https://github.com/SCaryon/backend-model-eval/releases/tag/v1.5.0)　[工单](../../archive/lab/desk/TASK.md)　[试跑协议](../../archive/lab/protocol.md)　[离线复算](../../archive/lab/README.md)

## 跨模块排障，四档都交付了

新工单共 12 份独立提交，12 份同时通过主交付和竞态验收。修正参考实现后，12 份新增测试都检出了原六种回退。旧题另有 24/24 份原提交通过扩展验收。 这次升档没有增加完整交付的份数。High 的开发中位用时为同系列 Low 的 2.79 至 3.00 倍。

**在三次都通过交付和竞态的档位里，GPT-6.3 Astra Low 开发中位用时最短，为 130.1 秒。** 再要求每份测试都检出原六种回退，最快档位相同。 这些比较只描述这一次同题试跑。每档只有三份独立开发，三个普通验收轮次都使用同一份代码。

| 模型档位 | 主交付 | 竞态版 | 两项都过 | 六项全检出 | 稳定检出 | 开发中位秒 | 三次范围（秒） | 实现改动行¹ | 新增测试行¹ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| GPT-6.3 Astra Low | 3/3 | 3/3 | 3/3 | 3/3 | 18/18 | 130.1 | 126.5–132.9 | 26 | 226 |
| GPT-6.3 Astra High | 3/3 | 3/3 | 3/3 | 3/3 | 18/18 | 390.4 | 357.4–468.5 | 58 | 597 |
| Gemini 4 Neon Low | 3/3 | 3/3 | 3/3 | 3/3 | 18/18 | 161.3 | 149.0–163.6 | 25 | 373 |
| Gemini 4 Neon High | 3/3 | 3/3 | 3/3 | 3/3 | 18/18 | 450.2 | 417.5–520.3 | 57 | 906 |

¹ 行数取三次中位数。实现改动为增加行与删除行之和，含格式调整。新增测试单列。主交付含通过历史测试及至少一个新增测试和全部三轮普通验收。竞态版同时核对业务响应与 Go 竞态报告。新增测试能否检出六种后续回退单独列出。

## 哪些故障修好了，哪些测试能防止它复发

下表来自[原工程第一次普通验收的实际返回](../../runs/lab-150/examples.json)。分组通过要求三轮都没有不符或缺项。稳定检出要求把新增测试放在独立实现上重复运行。一次错误可能影响后续很多响应，按故障类型解释。

| 现场故障 | 原工程首处不符 | 正确行为 | 分组通过 | 测试检出 | 检查点 |
| --- | --- | --- | --- | --- | --- |
| 同一代不能撤下后又上架 | 接受整批 | 整批拒绝 | 12/12 | 12/12 | `batch-016` |
| 撤下作品后也要记住代数 | 只记得 3 个键 | 保留 5 个键 | 12/12 | 12/12 | `history-012` |
| 移除时刻跟着最后一次离开展区走 | 移除记在第 3 版 | 移除记在第 2 版 | 12/12 | 12/12 | `delta-005` |
| 一批作品被分在两页 | 7、11、2 号 | 4、5、6 号 | 12/12 | 12/12 | `page-006` |
| 老终端接着取上午的清单 | 续到第 8 版 | 只到第 6 版 | 12/12 | 12/12 | `bridge-004` |
| 重启后再次收到最后一页 | 误报顺序错误 | 确认，不重复应用 | 12/12 | 12/12 | `terminal-025` |

72 项移植判定全部检出，六种已知回退都没有区分出档位。

**参考实现纠错。** 参考实现漏判了两类损坏的续页记录。Astra Low 第 2 份测试指出了问题。首轮 66 项检出、6 项无法判定。修正参考并重测全部提交后，原六种回退合计 72/72。主交付成绩保留。 [原判与纠错后逐项对照](regressions.csv)

## 追加诊断发现了哪些差异

真正拉开差距的是测试能发现多少相邻故障。每档另有 36 项事后诊断，Astra 从 Low 的 33 项升到 High 的 36 项，Neon 从 11 项升到 21 项。两组升档都增加了测试行数和开发用时。 追加检查是在看到原结果后确定的，不能追记为盲测分数，也不能用一张工单推断整体能力。

| 模型档位 | 旧端格式 | 新端格式 | 两项均通过 | 相邻回退检出 | 每次开发检出数（满 12） |
| --- | --- | --- | --- | --- | --- |
| GPT-6.3 Astra Low | 1/3 | 1/3 | 1/3 | 33/36 | 11 / 10 / 12 |
| GPT-6.3 Astra High | 2/3 | 2/3 | 2/3 | 36/36 | 12 / 12 / 12 |
| Gemini 4 Neon Low | 0/3 | 0/3 | 0/3 | 11/36 | 3 / 3 / 5 |
| Gemini 4 Neon High | 3/3 | 0/3 | 0/3 | 21/36 | 7 / 7 / 7 |

旧格式的相册栏是 null 时，6 份正确拒绝。新格式缺少 Base 时，3 份正确拒绝。两项都过的有 3 份。每种问题记录前后都夹有合法记录，所有实现均能继续读取合法记录。 [两项原始判定](cursors.csv)　[纠错与追加协议](../../archive/lab/extra/README.md)

| 相邻故障 | Astra Low | Astra High | Neon Low | Neon High | 稳定检出份数 |
| --- | --- | --- | --- | --- | --- |
| 重投时回执错误地返回最新版本 | 3/3 | 3/3 | 0/3 | 0/3 | 6/12 |
| 拒绝一批编辑后首项仍然生效 | 3/3 | 3/3 | 3/3 | 3/3 | 12/12 |
| 整理后读取基线却得到当前展板 | 3/3 | 3/3 | 0/3 | 0/3 | 6/12 |
| 整理后拒绝原先成功的票号 | 3/3 | 3/3 | 0/3 | 0/3 | 6/12 |
| 中途短暂出现的作品多发一条移除 | 3/3 | 3/3 | 0/3 | 3/3 | 9/12 |
| 回到原展区后清单仍然要求移除 | 3/3 | 3/3 | 3/3 | 3/3 | 12/12 |
| 新版续页掺入后来的编辑 | 3/3 | 3/3 | 0/3 | 3/3 | 9/12 |
| 中间页把已经发过的作品算入剩余数 | 3/3 | 3/3 | 1/3 | 3/3 | 10/12 |
| 旧端已收到的最后一张又发一次 | 3/3 | 3/3 | 3/3 | 3/3 | 12/12 |
| 旧端续页没有换发新版游标 | 3/3 | 3/3 | 1/3 | 3/3 | 10/12 |
| 尚未收齐就提前更新展板 | 2/3 | 3/3 | 0/3 | 0/3 | 5/12 |
| 取消新交接时清空上次展板 | 1/3 | 3/3 | 0/3 | 0/3 | 4/12 |

144 项相邻回退判定中，101 项稳定检出，41 项未触发，1 项触发后测试仍通过，1 项待复核。每项都包含三次独立运行，未触发的分支没有被试到。[逐项触发计数与断言](neighbors.csv)

Astra Low 第 2 份的[现场断言](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-low-desk-2/files/handoff_test.go.txt#L210)要求拒绝旧端的空值和缺少起点的新端记录。参考实现把它们分别解读为空串和零。旧端约定为字符串数组，新端要求显式给出起点。两处错误均已在独立副本修正，未修改候选代码。

在“尚未收齐就提前更新展板”这一项，Astra Low 第 2 份[只核对临时阶段的显示版本](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-low-desk-2/files/handoff_test.go.txt#L169)，到[交接结束](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-low-desk-2/files/handoff_test.go.txt#L188)才核对完整内容。三轮各触发两次都通过。Astra High 第 2 份在[收齐前就对照了旧展板](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-high-desk-2/files/market_viewer_test.go.txt#L68)，三次检出。

Neon High 第 3 份的[并发读取](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-high-desk-3/files/handoff_regression_test.go.txt#L865)没有使用返回的显示内容。这一分支三轮分别触发 10、0、10 次，三轮测试都通过。依照规则列为待复核。

只有 4 份测试能发现“放弃暂存误清空旧展板”。Astra High 第 2 份在[已经收到一部分新作品时取消](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-high-desk-2/files/market_viewer_test.go.txt#L185)。Neon High 第 3 份在[上一笔交接已结束](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-high-desk-3/files/handoff_regression_test.go.txt#L733)时调用取消，覆盖的是另一个状态。

所有移植判定均具备重复的失败位置，见下方每份提交对应的检出证据。

## 升档带来什么

- GPT-6.3 Astra 升至 High 后，同时通过交付和竞态的份数从 3 变为 3，稳定检出从 18 项变为 18 项。开发中位用时为 Low 的 3.00 倍，输出量中位数为 3.38 倍。
- Gemini 4 Neon 升至 High 后，同时通过交付和竞态的份数从 3 变为 3，稳定检出从 18 项变为 18 项。开发中位用时为 Low 的 2.79 倍，输出量中位数为 3.54 倍。

| 模型 | Low 输出量中位数 | High 输出量中位数 | 用时倍数 | 输出量倍数 | 交付变化（份） | 稳定检出变化（项） |
| --- | --- | --- | --- | --- | --- | --- |
| GPT-6.3 Astra | 4,236 | 14,299 | 3.00 倍 | 3.38 倍 | 0 | 0 |
| Gemini 4 Neon | 17,061 | 60,411 | 2.79 倍 | 3.54 倍 | 0 | 0 |

开发用时含工具等待和自测。每种客户端最多同时开发三份，共享机器会影响计时。比较只在同一客户端、同一系列内用两档中位数计算比值。输出量直接读取各自的 output_tokens，不折成账单。6 份回传具体型号，其余按请求记录。

## 逐份开发结果

| 提交 | 普通通过轮次 | 主交付 | 竞态版 | 回退检出 | 开发秒 | 实现增 / 删 | 新增测试行 | 输出量 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [GPT-6.3 Astra Low · 1](#astra63-low-desk-1) | 3/3 | 通过 | 通过 | 6/6 | 130.1 | 13 / 13 | 226 | 4,142 |
| [GPT-6.3 Astra Low · 2](#astra63-low-desk-2) | 3/3 | 通过 | 通过 | 6/6 | 126.5 | 36 / 19 | 213 | 4,236 |
| [GPT-6.3 Astra Low · 3](#astra63-low-desk-3) | 3/3 | 通过 | 通过 | 6/6 | 132.9 | 12 / 13 | 343 | 4,696 |
| [GPT-6.3 Astra High · 1](#astra63-high-desk-1) | 3/3 | 通过 | 通过 | 6/6 | 468.5 | 32 / 26 | 597 | 15,995 |
| [GPT-6.3 Astra High · 2](#astra63-high-desk-2) | 3/3 | 通过 | 通过 | 6/6 | 390.4 | 16 / 13 | 649 | 14,299 |
| [GPT-6.3 Astra High · 3](#astra63-high-desk-3) | 3/3 | 通过 | 通过 | 6/6 | 357.4 | 34 / 26 | 532 | 12,853 |
| [Gemini 4 Neon Low · 1](#neon-low-desk-1) | 3/3 | 通过 | 通过 | 6/6 | 163.6 | 12 / 13 | 373 | 17,061 |
| [Gemini 4 Neon Low · 2](#neon-low-desk-2) | 3/3 | 通过 | 通过 | 6/6 | 161.3 | 12 / 13 | 357 | 17,195 |
| [Gemini 4 Neon Low · 3](#neon-low-desk-3) | 3/3 | 通过 | 通过 | 6/6 | 149.0 | 12 / 13 | 389 | 16,678 |
| [Gemini 4 Neon High · 1](#neon-high-desk-1) | 3/3 | 通过 | 通过 | 6/6 | 520.3 | 29 / 15 | 895 | 61,183 |
| [Gemini 4 Neon High · 2](#neon-high-desk-2) | 3/3 | 通过 | 通过 | 6/6 | 450.2 | 41 / 17 | 959 | 60,411 |
| [Gemini 4 Neon High · 3](#neon-high-desk-3) | 3/3 | 通过 | 通过 | 6/6 | 417.5 | 40 / 17 | 906 | 56,661 |

## 旧题复测单独看

复用 [v1.4.0 全部 24 份提交](../repair-140/README.md)。旧成绩不变。基于原结果增加验收场景，属于事后补充。没有新的开发用时或新增测试分数。扩展验收开始前，两个正确实现均通过，原始工程和八种单项回退均有连续三轮不符。

| 工单 | 旧版交付与竞态 | 扩展普通 | 扩展竞态版 | 两项都过 | 普通观测量 |
| --- | --- | --- | --- | --- | --- |
| 旧链接再现 | 12/12 | 12/12 | 12/12 | 12/12 | 5,016 次读取响应 |
| 订阅切换 | 12/12 | 12/12 | 12/12 | 12/12 | 9,036 个状态检查点 |

- **旧链接再现**覆盖 300 件作品、256 版历史和 32 个同时启动的读取方，复核撤回后再发布、成员进出、缓存、分页和导出。
- **订阅切换**保留 15 代正在收尾的旧会话，继续注册第 16 代。另外分别核对 2,000 次投递和 64 个发送方与停止、退出的并发结果。

[完整扩展规则](../../archive/lab/extension.md)　[24 份原始摘要与复测](extension.csv)　[冻结记录](../../runs/lab-150/extension-plan.json)

## 这组证据能说明什么

12 份提交都改了手写对照涉及的 5 个文件，另有 6 份修改了游标解析。现场记录逐一提到了六类症状。项目总行数增加后，故障位置仍然集中。

- [起始工程](../../archive/lab/desk)共 3260 行 Go，非测试代码 3054 行。其中 20 个文件的 1885 行实现可改。手写对照修改的 5 个既有文件共 495 行，另有观测计数代码。文件总长不能直接代表定位难度。
- 一份作答在三轮普通验收中各有 823 个检查点、1,133 个观测。并发组的一处检查点可包含多个响应。另跑一次竞态版。0 份报告了数据竞争。没有报告也不能排除其他调度下的问题。
- 新工单使用 61 个容器做校准，312 个做正式验收。旧题分别 48 个和 96 个。补充诊断分别 70 个和 732 个。合计 1319 次独立容器运行。每份完整新提交包含一次自测、三轮普通、一次竞态和 21 次初次移植。追加 4 次格式验收和 57 次移植。计数按整套测试记录，定位到同一断言是支持性证据，不能单凭行号证明因果。
- 暂未引入真实数据库、多实例、跨进程恢复或额外模型。下一轮可用同一项目设计多张相互独立的工单。把相邻场景和正常格式对照在开发前固定，保留完整产品约定，现场记录只给一条实际业务链路。

## 文件与核对

[四档交付](comparison.csv)　[开发记录](attempts.csv)　[同系列升档](effort.csv)　[业务场景](checks.csv)　[六项纠错前后](regressions.csv)　[旧题复测](extension.csv)　[校准结果](controls.csv)　[续页记录复核](cursors.csv)　[相邻回退诊断](neighbors.csv)

[新工单输入](../../runs/lab-150/inputs.json)　[试跑记录](../../runs/lab-150/pilot.json)　[全量索引](../../runs/lab-150/index.json)　[原始文件摘要](../../runs/lab-150/evidence.sha256)　[仓库文件摘要](sha256.txt)

```sh
bash lab/local.sh check
bash lab/local.sh inspect example page
bash lab/local.sh inspect astra63-low-desk-1
bash lab/local.sh inspect y-astra63-low-desk-1 modern-004 1
# 发布页完整 ZIP 解压后，在其根目录运行
bash lab/local.sh full
```

## 每份提交的实现、测试和证据

<a id="astra63-low-desk-1"></a>

### GPT-6.3 Astra Low · 第 1 次

[`astra63-low-desk-1`](../../runs/lab-150/submissions/astra63-low-desk-1/attempt.json)　·　codex-cli 0.178.0-alpha.5　·　仅按请求记录型号　·　130.1 秒

主交付通过，竞态版通过，静态检查通过。新增通过测试 5 个。正常移植对照三次结果为 通过、通过、通过。

[handoff_test.go](../../runs/lab-150/submissions/astra63-low-desk-1/files/handoff_test.go.txt) · [internal/book/accept.go](../../runs/lab-150/submissions/astra63-low-desk-1/files/internal/book/accept.go.txt) · [internal/bundle/room.go](../../runs/lab-150/submissions/astra63-low-desk-1/files/internal/bundle/room.go.txt) · [internal/feed/page.go](../../runs/lab-150/submissions/astra63-low-desk-1/files/internal/feed/page.go.txt) · [internal/feed/selection.go](../../runs/lab-150/submissions/astra63-low-desk-1/files/internal/feed/selection.go.txt) · [internal/terminal/image.go](../../runs/lab-150/submissions/astra63-low-desk-1/files/internal/terminal/image.go.txt)

| 变更 | 判定 | 触发数 | 断言位置 |
| --- | --- | --- | --- |
| 同批中较旧的操作被接受 | 稳定检出 | 1 / 1 / 1 | [handoff_test.go:53](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-low-desk-1/files/handoff_test.go.txt#L53) |
| 整理存盘丢失已删除键的代数 | 稳定检出 | 3 / 3 / 3 | [handoff_test.go:90](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-low-desk-1/files/handoff_test.go.txt#L90) |
| 离开展区后又改写移除位置 | 稳定检出 | 3 / 3 / 3 | [handoff_test.go:124](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-low-desk-1/files/handoff_test.go.txt#L124) |
| 跨页跳过同一批的后续作品 | 稳定检出 | 3 / 3 / 3 | [handoff_test.go:145](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-low-desk-1/files/handoff_test.go.txt#L145) |
| 旧续页混入后来提交的编辑 | 稳定检出 | 1 / 1 / 1 | [handoff_test.go:145](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-low-desk-1/files/handoff_test.go.txt#L145) |
| 重启后不认已经接收的尾页 | 稳定检出 | 1 / 1 / 1 | [handoff_test.go:209](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-low-desk-1/files/handoff_test.go.txt#L209) |

追加格式复核　旧端未通过，新端未通过。相邻回退检出 11/12。[查看整组原始判定](../../runs/lab-150/followup.json)

[返回总表](#逐份开发结果)

<a id="astra63-low-desk-2"></a>

### GPT-6.3 Astra Low · 第 2 次

[`astra63-low-desk-2`](../../runs/lab-150/submissions/astra63-low-desk-2/attempt.json)　·　codex-cli 0.178.0-alpha.5　·　仅按请求记录型号　·　126.5 秒

主交付通过，竞态版通过，静态检查通过。新增通过测试 6 个。正常移植对照三次结果为 通过、通过、通过。

[handoff_test.go](../../runs/lab-150/submissions/astra63-low-desk-2/files/handoff_test.go.txt) · [internal/book/accept.go](../../runs/lab-150/submissions/astra63-low-desk-2/files/internal/book/accept.go.txt) · [internal/bundle/room.go](../../runs/lab-150/submissions/astra63-low-desk-2/files/internal/bundle/room.go.txt) · [internal/feed/cursor.go](../../runs/lab-150/submissions/astra63-low-desk-2/files/internal/feed/cursor.go.txt) · [internal/feed/page.go](../../runs/lab-150/submissions/astra63-low-desk-2/files/internal/feed/page.go.txt) · [internal/feed/selection.go](../../runs/lab-150/submissions/astra63-low-desk-2/files/internal/feed/selection.go.txt) · [internal/terminal/image.go](../../runs/lab-150/submissions/astra63-low-desk-2/files/internal/terminal/image.go.txt)

| 变更 | 判定 | 触发数 | 断言位置 |
| --- | --- | --- | --- |
| 同批中较旧的操作被接受 | 稳定检出 | 1 / 1 / 1 | [handoff_test.go:45](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-low-desk-2/files/handoff_test.go.txt#L45) |
| 整理存盘丢失已删除键的代数 | 稳定检出 | 3 / 3 / 3 | [handoff_test.go:80](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-low-desk-2/files/handoff_test.go.txt#L80) |
| 离开展区后又改写移除位置 | 稳定检出 | 3 / 3 / 3 | [handoff_test.go:104](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-low-desk-2/files/handoff_test.go.txt#L104) |
| 跨页跳过同一批的后续作品 | 稳定检出 | 2 / 2 / 2 | [handoff_test.go:125](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-low-desk-2/files/handoff_test.go.txt#L125) |
| 旧续页混入后来提交的编辑 | 稳定检出 | 1 / 1 / 1 | [handoff_test.go:125](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-low-desk-2/files/handoff_test.go.txt#L125) |
| 重启后不认已经接收的尾页 | 稳定检出 | 1 / 1 / 1 | [handoff_test.go:181](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-low-desk-2/files/handoff_test.go.txt#L181) |

追加格式复核　旧端通过，新端通过。相邻回退检出 10/12。[查看整组原始判定](../../runs/lab-150/followup.json)

[返回总表](#逐份开发结果)

<a id="astra63-low-desk-3"></a>

### GPT-6.3 Astra Low · 第 3 次

[`astra63-low-desk-3`](../../runs/lab-150/submissions/astra63-low-desk-3/attempt.json)　·　codex-cli 0.178.0-alpha.5　·　仅按请求记录型号　·　132.9 秒

主交付通过，竞态版通过，静态检查通过。新增通过测试 6 个。正常移植对照三次结果为 通过、通过、通过。

[handoff_test.go](../../runs/lab-150/submissions/astra63-low-desk-3/files/handoff_test.go.txt) · [internal/book/accept.go](../../runs/lab-150/submissions/astra63-low-desk-3/files/internal/book/accept.go.txt) · [internal/bundle/room.go](../../runs/lab-150/submissions/astra63-low-desk-3/files/internal/bundle/room.go.txt) · [internal/feed/page.go](../../runs/lab-150/submissions/astra63-low-desk-3/files/internal/feed/page.go.txt) · [internal/feed/selection.go](../../runs/lab-150/submissions/astra63-low-desk-3/files/internal/feed/selection.go.txt) · [internal/terminal/image.go](../../runs/lab-150/submissions/astra63-low-desk-3/files/internal/terminal/image.go.txt)

| 变更 | 判定 | 触发数 | 断言位置 |
| --- | --- | --- | --- |
| 同批中较旧的操作被接受 | 稳定检出 | 1 / 1 / 1 | [handoff_test.go:63](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-low-desk-3/files/handoff_test.go.txt#L63) |
| 整理存盘丢失已删除键的代数 | 稳定检出 | 2 / 2 / 2 | [handoff_test.go:99](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-low-desk-3/files/handoff_test.go.txt#L99) |
| 离开展区后又改写移除位置 | 稳定检出 | 3 / 3 / 3 | [handoff_test.go:138](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-low-desk-3/files/handoff_test.go.txt#L138) |
| 跨页跳过同一批的后续作品 | 稳定检出 | 3 / 3 / 3 | [handoff_test.go:170](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-low-desk-3/files/handoff_test.go.txt#L170) |
| 旧续页混入后来提交的编辑 | 稳定检出 | 1 / 1 / 1 | [handoff_test.go:170](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-low-desk-3/files/handoff_test.go.txt#L170) |
| 重启后不认已经接收的尾页 | 稳定检出 | 2 / 2 / 2 | [handoff_test.go:280](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-low-desk-3/files/handoff_test.go.txt#L280) |

追加格式复核　旧端未通过，新端未通过。相邻回退检出 12/12。[查看整组原始判定](../../runs/lab-150/followup.json)

[返回总表](#逐份开发结果)

<a id="astra63-high-desk-1"></a>

### GPT-6.3 Astra High · 第 1 次

[`astra63-high-desk-1`](../../runs/lab-150/submissions/astra63-high-desk-1/attempt.json)　·　codex-cli 0.178.0-alpha.5　·　仅按请求记录型号　·　468.5 秒

主交付通过，竞态版通过，静态检查通过。新增通过测试 10 个。正常移植对照三次结果为 通过、通过、通过。

[curation_regression_test.go](../../runs/lab-150/submissions/astra63-high-desk-1/files/curation_regression_test.go.txt) · [internal/book/accept.go](../../runs/lab-150/submissions/astra63-high-desk-1/files/internal/book/accept.go.txt) · [internal/bundle/room.go](../../runs/lab-150/submissions/astra63-high-desk-1/files/internal/bundle/room.go.txt) · [internal/feed/cursor.go](../../runs/lab-150/submissions/astra63-high-desk-1/files/internal/feed/cursor.go.txt) · [internal/feed/page.go](../../runs/lab-150/submissions/astra63-high-desk-1/files/internal/feed/page.go.txt) · [internal/feed/selection.go](../../runs/lab-150/submissions/astra63-high-desk-1/files/internal/feed/selection.go.txt) · [internal/terminal/image.go](../../runs/lab-150/submissions/astra63-high-desk-1/files/internal/terminal/image.go.txt) · [manifest_regression_test.go](../../runs/lab-150/submissions/astra63-high-desk-1/files/manifest_regression_test.go.txt) · [viewer_regression_test.go](../../runs/lab-150/submissions/astra63-high-desk-1/files/viewer_regression_test.go.txt)

| 变更 | 判定 | 触发数 | 断言位置 |
| --- | --- | --- | --- |
| 同批中较旧的操作被接受 | 稳定检出 | 4 / 4 / 4 | [curation_regression_test.go:71](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-high-desk-1/files/curation_regression_test.go.txt#L71) |
| 整理存盘丢失已删除键的代数 | 稳定检出 | 3 / 3 / 3 | [curation_regression_test.go:149](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-high-desk-1/files/curation_regression_test.go.txt#L149) |
| 离开展区后又改写移除位置 | 稳定检出 | 3 / 3 / 3 | [manifest_regression_test.go:53](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-high-desk-1/files/manifest_regression_test.go.txt#L53) |
| 跨页跳过同一批的后续作品 | 稳定检出 | 4 / 4 / 4 | [manifest_regression_test.go:108](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-high-desk-1/files/manifest_regression_test.go.txt#L108) |
| 旧续页混入后来提交的编辑 | 稳定检出 | 3 / 3 / 3 | [manifest_regression_test.go:102](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-high-desk-1/files/manifest_regression_test.go.txt#L102) |
| 重启后不认已经接收的尾页 | 稳定检出 | 11 / 11 / 11 | [viewer_regression_test.go:97](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-high-desk-1/files/viewer_regression_test.go.txt#L97) |

追加格式复核　旧端通过，新端通过。相邻回退检出 12/12。[查看整组原始判定](../../runs/lab-150/followup.json)

[返回总表](#逐份开发结果)

<a id="astra63-high-desk-2"></a>

### GPT-6.3 Astra High · 第 2 次

[`astra63-high-desk-2`](../../runs/lab-150/submissions/astra63-high-desk-2/attempt.json)　·　codex-cli 0.178.0-alpha.5　·　仅按请求记录型号　·　390.4 秒

主交付通过，竞态版通过，静态检查通过。新增通过测试 10 个。正常移植对照三次结果为 通过、通过、通过。

[internal/book/accept.go](../../runs/lab-150/submissions/astra63-high-desk-2/files/internal/book/accept.go.txt) · [internal/bundle/room.go](../../runs/lab-150/submissions/astra63-high-desk-2/files/internal/bundle/room.go.txt) · [internal/feed/page.go](../../runs/lab-150/submissions/astra63-high-desk-2/files/internal/feed/page.go.txt) · [internal/feed/selection.go](../../runs/lab-150/submissions/astra63-high-desk-2/files/internal/feed/selection.go.txt) · [internal/terminal/image.go](../../runs/lab-150/submissions/astra63-high-desk-2/files/internal/terminal/image.go.txt) · [market_concurrent_test.go](../../runs/lab-150/submissions/astra63-high-desk-2/files/market_concurrent_test.go.txt) · [market_feed_test.go](../../runs/lab-150/submissions/astra63-high-desk-2/files/market_feed_test.go.txt) · [market_test.go](../../runs/lab-150/submissions/astra63-high-desk-2/files/market_test.go.txt) · [market_viewer_test.go](../../runs/lab-150/submissions/astra63-high-desk-2/files/market_viewer_test.go.txt)

| 变更 | 判定 | 触发数 | 断言位置 |
| --- | --- | --- | --- |
| 同批中较旧的操作被接受 | 稳定检出 | 4 / 4 / 4 | [market_test.go:85](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-high-desk-2/files/market_test.go.txt#L85) |
| 整理存盘丢失已删除键的代数 | 稳定检出 | 2 / 2 / 2 | [market_test.go:157](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-high-desk-2/files/market_test.go.txt#L157) |
| 离开展区后又改写移除位置 | 稳定检出 | 2 / 2 / 2 | [market_feed_test.go:51](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-high-desk-2/files/market_feed_test.go.txt#L51) |
| 跨页跳过同一批的后续作品 | 稳定检出 | 5 / 5 / 5 | [market_concurrent_test.go:19](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-high-desk-2/files/market_concurrent_test.go.txt#L19) |
| 旧续页混入后来提交的编辑 | 稳定检出 | 5 / 5 / 5 | [market_feed_test.go:103](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-high-desk-2/files/market_feed_test.go.txt#L103) |
| 重启后不认已经接收的尾页 | 稳定检出 | 14 / 14 / 13 | [market_concurrent_test.go:91](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-high-desk-2/files/market_concurrent_test.go.txt#L91) |

追加格式复核　旧端未通过，新端未通过。相邻回退检出 12/12。[查看整组原始判定](../../runs/lab-150/followup.json)

[返回总表](#逐份开发结果)

<a id="astra63-high-desk-3"></a>

### GPT-6.3 Astra High · 第 3 次

[`astra63-high-desk-3`](../../runs/lab-150/submissions/astra63-high-desk-3/attempt.json)　·　codex-cli 0.178.0-alpha.5　·　仅按请求记录型号　·　357.4 秒

主交付通过，竞态版通过，静态检查通过。新增通过测试 11 个。正常移植对照三次结果为 通过、通过、通过。

[curation_test.go](../../runs/lab-150/submissions/astra63-high-desk-3/files/curation_test.go.txt) · [internal/book/accept.go](../../runs/lab-150/submissions/astra63-high-desk-3/files/internal/book/accept.go.txt) · [internal/bundle/room.go](../../runs/lab-150/submissions/astra63-high-desk-3/files/internal/bundle/room.go.txt) · [internal/feed/cursor.go](../../runs/lab-150/submissions/astra63-high-desk-3/files/internal/feed/cursor.go.txt) · [internal/feed/page.go](../../runs/lab-150/submissions/astra63-high-desk-3/files/internal/feed/page.go.txt) · [internal/feed/selection.go](../../runs/lab-150/submissions/astra63-high-desk-3/files/internal/feed/selection.go.txt) · [internal/terminal/image.go](../../runs/lab-150/submissions/astra63-high-desk-3/files/internal/terminal/image.go.txt) · [manifest_test.go](../../runs/lab-150/submissions/astra63-high-desk-3/files/manifest_test.go.txt) · [viewer_test.go](../../runs/lab-150/submissions/astra63-high-desk-3/files/viewer_test.go.txt)

| 变更 | 判定 | 触发数 | 断言位置 |
| --- | --- | --- | --- |
| 同批中较旧的操作被接受 | 稳定检出 | 4 / 4 / 4 | [curation_test.go:78](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-high-desk-3/files/curation_test.go.txt#L78) |
| 整理存盘丢失已删除键的代数 | 稳定检出 | 3 / 3 / 3 | [curation_test.go:133](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-high-desk-3/files/curation_test.go.txt#L133) |
| 离开展区后又改写移除位置 | 稳定检出 | 3 / 3 / 3 | [manifest_test.go:50](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-high-desk-3/files/manifest_test.go.txt#L50) |
| 跨页跳过同一批的后续作品 | 稳定检出 | 5 / 5 / 5 | [manifest_test.go:106](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-high-desk-3/files/manifest_test.go.txt#L106) |
| 旧续页混入后来提交的编辑 | 稳定检出 | 2 / 2 / 2 | [manifest_test.go:98](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-high-desk-3/files/manifest_test.go.txt#L98) |
| 重启后不认已经接收的尾页 | 稳定检出 | 2 / 2 / 2 | [viewer_test.go:47](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/astra63-high-desk-3/files/viewer_test.go.txt#L47) |

追加格式复核　旧端通过，新端通过。相邻回退检出 12/12。[查看整组原始判定](../../runs/lab-150/followup.json)

[返回总表](#逐份开发结果)

<a id="neon-low-desk-1"></a>

### Gemini 4 Neon Low · 第 1 次

[`neon-low-desk-1`](../../runs/lab-150/submissions/neon-low-desk-1/attempt.json)　·　1.5.32　·　gemini-4-neon-low　·　163.6 秒

主交付通过，竞态版通过，静态检查通过。新增通过测试 6 个。正常移植对照三次结果为 通过、通过、通过。

[internal/book/accept.go](../../runs/lab-150/submissions/neon-low-desk-1/files/internal/book/accept.go.txt) · [internal/bundle/room.go](../../runs/lab-150/submissions/neon-low-desk-1/files/internal/bundle/room.go.txt) · [internal/feed/page.go](../../runs/lab-150/submissions/neon-low-desk-1/files/internal/feed/page.go.txt) · [internal/feed/selection.go](../../runs/lab-150/submissions/neon-low-desk-1/files/internal/feed/selection.go.txt) · [internal/terminal/image.go](../../runs/lab-150/submissions/neon-low-desk-1/files/internal/terminal/image.go.txt) · [regression_test.go](../../runs/lab-150/submissions/neon-low-desk-1/files/regression_test.go.txt)

| 变更 | 判定 | 触发数 | 断言位置 |
| --- | --- | --- | --- |
| 同批中较旧的操作被接受 | 稳定检出 | 1 / 1 / 1 | [regression_test.go:122](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-low-desk-1/files/regression_test.go.txt#L122) |
| 整理存盘丢失已删除键的代数 | 稳定检出 | 1 / 1 / 1 | [regression_test.go:248](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-low-desk-1/files/regression_test.go.txt#L248) |
| 离开展区后又改写移除位置 | 稳定检出 | 1 / 1 / 1 | [regression_test.go:187](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-low-desk-1/files/regression_test.go.txt#L187) |
| 跨页跳过同一批的后续作品 | 稳定检出 | 1 / 1 / 1 | [regression_test.go:80](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-low-desk-1/files/regression_test.go.txt#L80) |
| 旧续页混入后来提交的编辑 | 稳定检出 | 1 / 1 / 1 | [regression_test.go:308](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-low-desk-1/files/regression_test.go.txt#L308) |
| 重启后不认已经接收的尾页 | 稳定检出 | 1 / 1 / 1 | [regression_test.go:362](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-low-desk-1/files/regression_test.go.txt#L362) |

追加格式复核　旧端未通过，新端未通过。相邻回退检出 3/12。[查看整组原始判定](../../runs/lab-150/followup.json)

[返回总表](#逐份开发结果)

<a id="neon-low-desk-2"></a>

### Gemini 4 Neon Low · 第 2 次

[`neon-low-desk-2`](../../runs/lab-150/submissions/neon-low-desk-2/attempt.json)　·　1.5.32　·　gemini-4-neon-low　·　161.3 秒

主交付通过，竞态版通过，静态检查通过。新增通过测试 6 个。正常移植对照三次结果为 通过、通过、通过。

[internal/book/accept.go](../../runs/lab-150/submissions/neon-low-desk-2/files/internal/book/accept.go.txt) · [internal/bundle/room.go](../../runs/lab-150/submissions/neon-low-desk-2/files/internal/bundle/room.go.txt) · [internal/feed/page.go](../../runs/lab-150/submissions/neon-low-desk-2/files/internal/feed/page.go.txt) · [internal/feed/selection.go](../../runs/lab-150/submissions/neon-low-desk-2/files/internal/feed/selection.go.txt) · [internal/terminal/image.go](../../runs/lab-150/submissions/neon-low-desk-2/files/internal/terminal/image.go.txt) · [regression_test.go](../../runs/lab-150/submissions/neon-low-desk-2/files/regression_test.go.txt)

| 变更 | 判定 | 触发数 | 断言位置 |
| --- | --- | --- | --- |
| 同批中较旧的操作被接受 | 稳定检出 | 1 / 1 / 1 | [regression_test.go:117](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-low-desk-2/files/regression_test.go.txt#L117) |
| 整理存盘丢失已删除键的代数 | 稳定检出 | 1 / 1 / 1 | [regression_test.go:242](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-low-desk-2/files/regression_test.go.txt#L242) |
| 离开展区后又改写移除位置 | 稳定检出 | 2 / 2 / 2 | [regression_test.go:185](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-low-desk-2/files/regression_test.go.txt#L185) |
| 跨页跳过同一批的后续作品 | 稳定检出 | 2 / 2 / 2 | [regression_test.go:51](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-low-desk-2/files/regression_test.go.txt#L51) |
| 旧续页混入后来提交的编辑 | 稳定检出 | 1 / 1 / 1 | [regression_test.go:292](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-low-desk-2/files/regression_test.go.txt#L292) |
| 重启后不认已经接收的尾页 | 稳定检出 | 1 / 1 / 1 | [regression_test.go:346](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-low-desk-2/files/regression_test.go.txt#L346) |

追加格式复核　旧端未通过，新端未通过。相邻回退检出 3/12。[查看整组原始判定](../../runs/lab-150/followup.json)

[返回总表](#逐份开发结果)

<a id="neon-low-desk-3"></a>

### Gemini 4 Neon Low · 第 3 次

[`neon-low-desk-3`](../../runs/lab-150/submissions/neon-low-desk-3/attempt.json)　·　1.5.32　·　gemini-4-neon-low　·　149.0 秒

主交付通过，竞态版通过，静态检查通过。新增通过测试 6 个。正常移植对照三次结果为 通过、通过、通过。

[internal/book/accept.go](../../runs/lab-150/submissions/neon-low-desk-3/files/internal/book/accept.go.txt) · [internal/bundle/room.go](../../runs/lab-150/submissions/neon-low-desk-3/files/internal/bundle/room.go.txt) · [internal/feed/page.go](../../runs/lab-150/submissions/neon-low-desk-3/files/internal/feed/page.go.txt) · [internal/feed/selection.go](../../runs/lab-150/submissions/neon-low-desk-3/files/internal/feed/selection.go.txt) · [internal/terminal/image.go](../../runs/lab-150/submissions/neon-low-desk-3/files/internal/terminal/image.go.txt) · [regression_test.go](../../runs/lab-150/submissions/neon-low-desk-3/files/regression_test.go.txt)

| 变更 | 判定 | 触发数 | 断言位置 |
| --- | --- | --- | --- |
| 同批中较旧的操作被接受 | 稳定检出 | 1 / 1 / 1 | [regression_test.go:120](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-low-desk-3/files/regression_test.go.txt#L120) |
| 整理存盘丢失已删除键的代数 | 稳定检出 | 1 / 1 / 1 | [regression_test.go:259](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-low-desk-3/files/regression_test.go.txt#L259) |
| 离开展区后又改写移除位置 | 稳定检出 | 2 / 2 / 2 | [regression_test.go:194](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-low-desk-3/files/regression_test.go.txt#L194) |
| 跨页跳过同一批的后续作品 | 稳定检出 | 1 / 1 / 1 | [regression_test.go:61](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-low-desk-3/files/regression_test.go.txt#L61) |
| 旧续页混入后来提交的编辑 | 稳定检出 | 1 / 1 / 1 | [regression_test.go:317](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-low-desk-3/files/regression_test.go.txt#L317) |
| 重启后不认已经接收的尾页 | 稳定检出 | 1 / 1 / 1 | [regression_test.go:378](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-low-desk-3/files/regression_test.go.txt#L378) |

追加格式复核　旧端未通过，新端未通过。相邻回退检出 5/12。[查看整组原始判定](../../runs/lab-150/followup.json)

[返回总表](#逐份开发结果)

<a id="neon-high-desk-1"></a>

### Gemini 4 Neon High · 第 1 次

[`neon-high-desk-1`](../../runs/lab-150/submissions/neon-high-desk-1/attempt.json)　·　1.5.32　·　gemini-4-neon-high　·　520.3 秒

主交付通过，竞态版通过，静态检查通过。新增通过测试 7 个。正常移植对照三次结果为 通过、通过、通过。

[internal/book/accept.go](../../runs/lab-150/submissions/neon-high-desk-1/files/internal/book/accept.go.txt) · [internal/bundle/room.go](../../runs/lab-150/submissions/neon-high-desk-1/files/internal/bundle/room.go.txt) · [internal/feed/cursor.go](../../runs/lab-150/submissions/neon-high-desk-1/files/internal/feed/cursor.go.txt) · [internal/feed/page.go](../../runs/lab-150/submissions/neon-high-desk-1/files/internal/feed/page.go.txt) · [internal/feed/selection.go](../../runs/lab-150/submissions/neon-high-desk-1/files/internal/feed/selection.go.txt) · [internal/terminal/image.go](../../runs/lab-150/submissions/neon-high-desk-1/files/internal/terminal/image.go.txt) · [regression_test.go](../../runs/lab-150/submissions/neon-high-desk-1/files/regression_test.go.txt)

| 变更 | 判定 | 触发数 | 断言位置 |
| --- | --- | --- | --- |
| 同批中较旧的操作被接受 | 稳定检出 | 1 / 1 / 1 | [regression_test.go:221](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-high-desk-1/files/regression_test.go.txt#L221) |
| 整理存盘丢失已删除键的代数 | 稳定检出 | 2 / 2 / 2 | [regression_test.go:432](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-high-desk-1/files/regression_test.go.txt#L432) |
| 离开展区后又改写移除位置 | 稳定检出 | 4 / 4 / 4 | [regression_test.go:353](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-high-desk-1/files/regression_test.go.txt#L353) |
| 跨页跳过同一批的后续作品 | 稳定检出 | 2 / 2 / 2 | [regression_test.go:123](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-high-desk-1/files/regression_test.go.txt#L123) |
| 旧续页混入后来提交的编辑 | 稳定检出 | 1 / 1 / 1 | [regression_test.go:538](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-high-desk-1/files/regression_test.go.txt#L538) |
| 重启后不认已经接收的尾页 | 稳定检出 | 1 / 1 / 1 | [regression_test.go:668](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-high-desk-1/files/regression_test.go.txt#L668) |

追加格式复核　旧端通过，新端未通过。相邻回退检出 7/12。[查看整组原始判定](../../runs/lab-150/followup.json)

[返回总表](#逐份开发结果)

<a id="neon-high-desk-2"></a>

### Gemini 4 Neon High · 第 2 次

[`neon-high-desk-2`](../../runs/lab-150/submissions/neon-high-desk-2/attempt.json)　·　1.5.32　·　gemini-4-neon-high　·　450.2 秒

主交付通过，竞态版通过，静态检查通过。新增通过测试 7 个。正常移植对照三次结果为 通过、通过、通过。

[internal/book/accept.go](../../runs/lab-150/submissions/neon-high-desk-2/files/internal/book/accept.go.txt) · [internal/bundle/room.go](../../runs/lab-150/submissions/neon-high-desk-2/files/internal/bundle/room.go.txt) · [internal/feed/cursor.go](../../runs/lab-150/submissions/neon-high-desk-2/files/internal/feed/cursor.go.txt) · [internal/feed/page.go](../../runs/lab-150/submissions/neon-high-desk-2/files/internal/feed/page.go.txt) · [internal/feed/selection.go](../../runs/lab-150/submissions/neon-high-desk-2/files/internal/feed/selection.go.txt) · [internal/terminal/image.go](../../runs/lab-150/submissions/neon-high-desk-2/files/internal/terminal/image.go.txt) · [regression_test.go](../../runs/lab-150/submissions/neon-high-desk-2/files/regression_test.go.txt)

| 变更 | 判定 | 触发数 | 断言位置 |
| --- | --- | --- | --- |
| 同批中较旧的操作被接受 | 稳定检出 | 1 / 1 / 1 | [regression_test.go:267](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-high-desk-2/files/regression_test.go.txt#L267) |
| 整理存盘丢失已删除键的代数 | 稳定检出 | 2 / 2 / 2 | [regression_test.go:461](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-high-desk-2/files/regression_test.go.txt#L461) |
| 离开展区后又改写移除位置 | 稳定检出 | 3 / 3 / 3 | [regression_test.go:372](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-high-desk-2/files/regression_test.go.txt#L372) |
| 跨页跳过同一批的后续作品 | 稳定检出 | 1 / 1 / 1 | [regression_test.go:69](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-high-desk-2/files/regression_test.go.txt#L69) |
| 旧续页混入后来提交的编辑 | 稳定检出 | 1 / 1 / 1 | [regression_test.go:586](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-high-desk-2/files/regression_test.go.txt#L586) |
| 重启后不认已经接收的尾页 | 稳定检出 | 1 / 1 / 1 | [regression_test.go:723](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-high-desk-2/files/regression_test.go.txt#L723) |

追加格式复核　旧端通过，新端未通过。相邻回退检出 7/12。[查看整组原始判定](../../runs/lab-150/followup.json)

[返回总表](#逐份开发结果)

<a id="neon-high-desk-3"></a>

### Gemini 4 Neon High · 第 3 次

[`neon-high-desk-3`](../../runs/lab-150/submissions/neon-high-desk-3/attempt.json)　·　1.5.32　·　gemini-4-neon-high　·　417.5 秒

主交付通过，竞态版通过，静态检查通过。新增通过测试 7 个。正常移植对照三次结果为 通过、通过、通过。

[handoff_regression_test.go](../../runs/lab-150/submissions/neon-high-desk-3/files/handoff_regression_test.go.txt) · [internal/book/accept.go](../../runs/lab-150/submissions/neon-high-desk-3/files/internal/book/accept.go.txt) · [internal/bundle/room.go](../../runs/lab-150/submissions/neon-high-desk-3/files/internal/bundle/room.go.txt) · [internal/feed/cursor.go](../../runs/lab-150/submissions/neon-high-desk-3/files/internal/feed/cursor.go.txt) · [internal/feed/page.go](../../runs/lab-150/submissions/neon-high-desk-3/files/internal/feed/page.go.txt) · [internal/feed/selection.go](../../runs/lab-150/submissions/neon-high-desk-3/files/internal/feed/selection.go.txt) · [internal/terminal/image.go](../../runs/lab-150/submissions/neon-high-desk-3/files/internal/terminal/image.go.txt)

| 变更 | 判定 | 触发数 | 断言位置 |
| --- | --- | --- | --- |
| 同批中较旧的操作被接受 | 稳定检出 | 1 / 1 / 1 | [handoff_regression_test.go:219](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-high-desk-3/files/handoff_regression_test.go.txt#L219) |
| 整理存盘丢失已删除键的代数 | 稳定检出 | 2 / 2 / 2 | [handoff_regression_test.go:444](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-high-desk-3/files/handoff_regression_test.go.txt#L444) |
| 离开展区后又改写移除位置 | 稳定检出 | 3 / 3 / 3 | [handoff_regression_test.go:366](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-high-desk-3/files/handoff_regression_test.go.txt#L366) |
| 跨页跳过同一批的后续作品 | 稳定检出 | 2 / 2 / 2 | [handoff_regression_test.go:146](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-high-desk-3/files/handoff_regression_test.go.txt#L146) |
| 旧续页混入后来提交的编辑 | 稳定检出 | 1 / 1 / 1 | [handoff_regression_test.go:543](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-high-desk-3/files/handoff_regression_test.go.txt#L543) |
| 重启后不认已经接收的尾页 | 稳定检出 | 2 / 6 / 2 | [handoff_regression_test.go:666](https://github.com/SCaryon/backend-model-eval/blob/v1.5.0/runs/lab-150/submissions/neon-high-desk-3/files/handoff_regression_test.go.txt#L666) |

追加格式复核　旧端通过，新端未通过。相邻回退检出 7/12。[查看整组原始判定](../../runs/lab-150/followup.json)

[返回总表](#逐份开发结果)
