# 存量项目排障 · v1.4.0

[看本次结果](../reports/repair-140/README.md)　[下载交互网页、PDF 和完整包](https://github.com/SCaryon/backend-model-eval/releases/tag/v1.4.0)　[试跑前冻结的协议](protocol.md)　[Issue #3 的核对与落实](review.md)

这一版关心三个可以分别查证的问题。工单修好了吗？同一套业务在带竞态检测的程序里还正确吗？以后有人改坏代码，模型补写的测试能指出哪一处行为变了吗？

## 从工单开始看

| 工单 | 原始工程 | 客服看到的现象 | 项目约定 |
| --- | --- | --- | --- |
| [F-4821 旧链接再现](tasks/folio/TASK.md) | 13 个 Go 文件，787 行 | 访客从旧书签又看到了撤回过的作品，部分阅读器的计数对不上。[现场记录](tasks/folio/incidents/4821.log) | [业务文档](tasks/folio/docs) · [资源和提交](tasks/folio/BOUNDS.md) |
| [S-730 订阅切换](tasks/stream/TASK.md) | 11 个 Go 文件，606 行 | 切换订阅后旧会话一直在停止，新会话突然不再更新。[现场记录](tasks/stream/incidents/730.log) | [业务文档](tasks/stream/docs) · [资源和提交](tasks/stream/BOUNDS.md) |

行数按初始工程的 Go 源文件计算，含既有测试与空行。两个案例沿用 Go 1.24 的标准库，工单与业务记录都是本地构造。工具会话、改动源码和验收数据来自本次实跑。开发目录里只有对应起始工程。客服记录描述现象，各包与产品文档保留兼容约定，验收事件序列和修复副本单独存放。

每题校准了正确实现、未改动工程及四份已知错误实现，再用两个程序验证竞态检测器。先在每题用四个档位各开发三次。某题全过、全未过，或没有连续三轮可复现差异，就保留试跑结果并停止该题扩量。若只有两档 Low 全过，则单独核对其他档位的失败。工具或环境异常也需要暂停核查。[试跑记录](../runs/repair-140/pilot.json)与[分题决定](../runs/repair-140/expansion.json)相互绑定。获准扩量的题目保留原 12 份，再补足其余 15 档各三份。试跑参与选题，样本范围限于入选工单。

目前只测这两道多包工单。尚未覆盖更大代码库的六道故障题、跨实例数据库事务和混合版本迁移。上一版的负载实验单独保留，不与本轮排障合算总分。

## 两种离线复核

在仓库根目录运行。需要现代 Node.js 和 Bash，本次用 Node.js 23.11.0。所有复核使用内置模块，无需联网、Docker、模型密钥或生成额度。复核重算已有观测，不调用模型，不执行候选代码。

| 获取方式 | 命令 | 检查范围 |
| --- | --- | --- |
| Git 检出或 GitHub 自动生成的 Source code | `bash repair/local.sh check` | 核对清单、原始题包、校准结果、提交源码、会话摘要、逐轮判定、分题扩量和 CSV、Markdown。检查摘要之间的一致性。 |
| [发布页](https://github.com/SCaryon/backend-model-eval/releases/tag/v1.4.0)的 `backend-model-eval-v1.4.0.zip` | `bash repair/local.sh full` | 另核对全部原始验收记录。逐份读取退出状态、业务响应、测试输出和竞争报告，复算判定，重建并比对 HTML、Markdown、CSV。校验 PDF 摘要。 |

完整包的 `reports/repair-140/index.html` 内含数据、代码差异与五张 CSV，可离线打开。PDF 由同一个 HTML 的打印布局生成。印刷时间、字体和浏览器版本可能改变 PDF 字节，离线复核使用已发布文件的 SHA-256。下载多个附件时，可以在下载目录用 `shasum -a 256 -c SHA256SUMS.txt` 核对清单里的全部文件。

原始验收记录只进完整版 ZIP。历史版本按各自的发布包复核。当前仓库里的 `bash field/local.sh check` 会指出 v1.3.0 的校验范围。需要当时每条业务响应时，在 [v1.3.0 完整包](https://github.com/SCaryon/backend-model-eval/releases/tag/v1.3.0)中执行对应检查。保留历史标签和既有 Git 历史。

## 核对一份提交

在[逐次表](../reports/repair-140/attempts.csv)复制第一列的会话名。以下以同一份试跑为例。前三条在轻量检出即可运行。

```sh
node repair/inspect.mjs astra63-low-stream-1 overview
node repair/inspect.mjs astra63-low-stream-1 source
node repair/inspect.mjs astra63-low-stream-1 test
```

以下在完整包内分别读取普通第 1 轮、竞态版以及移植后第 1 次测试的原始记录。作品题可按 F 开头的检查点编号追查，订阅题按事件名追查。省略检查点即可看当轮全部观测。

```sh
node repair/inspect.mjs astra63-low-stream-1 trace 1 pool.second
node repair/inspect.mjs astra63-low-stream-1 race board.complete
node repair/inspect.mjs astra63-low-stream-1 test join 1
```

如需查阅完整工程，`node repair/inspect.mjs astra63-low-stream-1 extract example` 会将题包和已核验改动复制到新的 `.local/example` 目录，已有同名目录时停止。不会执行代码。报告中的实现行数按照原代码与提交源码的最长公共子序列计算新增行和删除行，测试文件单独统计。仅用行数描述改动规模。

## 证据索引

- [冻结输入](../runs/repair-140/inputs.json)含命令参数、候选档位、工具版本、题包、评分代码摘要和所有潜在任务。未获扩量的任务只有排期，无成绩。[校准摘要](../runs/repair-140/calibration.json)对应[原始对照](../runs/repair-140/controls)。
- [开发记录](../runs/repair-140/submissions)保留命令事件类别、相对时间、用量和各次改动。消息文字、工具完整对话和账号材料均不入包。会话仅记录工具实际回传的型号。缺少回传时只给出请求型号。工具输出统计口径不同，不直接折算费用。
- [逐轮判定](../runs/repair-140/observations.json)及[验收文件清单](../runs/repair-140/evidence.sha256)一一对应原始记录。SHA-256 清单中的相对路径从 `runs/repair-140/evidence` 起算。[仓库清单](../reports/repair-140/sha256.txt)另含[网页和 PDF 摘要](../reports/repair-140/artifacts.sha256)。
- [业务判定](judge/assess.mjs)汇总[合辑版本](judge/folio.mjs)和[订阅生命周期](judge/stream.mjs)。[竞态镜像](judge/Race.Dockerfile)单独使用 CGO。普通验收、竞态和[测试移植](judge/tests.mjs)分列。[补充核对](crosscheck.mjs)对通过轮的固定响应与已校准参考实现逐条比较，并回查每组稳定检出的三次触发、失败测试名和断言行。并发写入时允许多个合法快照，仍由原业务判定逐条验证。
- [升档差异](../reports/repair-140/effort.csv)标明共同试跑档和扩量后的相邻档位。用时比、输出比分别按同一工单、同一系列两档的中位数相除。相邻档位对照共享部分样本，不视作独立重复实验。

## 阅读测试移植记录

工单 | 四个变更键
--- | ---
作品 | `gap` 撤回再发布、`memo` 热缓存、`member` 退出后重入、`export` 导出漏算已翻过的作品
订阅 | `cancel` 在途取消、`pending` 排队票据、`detach` 旧会话退出抹掉新路由、`join` 退出漏等历史会话

`control` 指手写的正常实现。正常对照需连续三次通过并有共同的实际通过测试。某种变更只有三次实际触发、三次均由测试断言失败退出，并留下同一失败测试名与同一新增源码行，才记为稳定检出。重复日志、部分触发、超时和崩溃均不能单独证明检出。输出行可能指向辅助函数调用处。检出结果只能描述这四种变更。一次带竞态检测的执行同样无法证明其他调度顺序下没有数据竞争。
