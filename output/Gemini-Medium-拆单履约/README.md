# Gemini Medium · 拆单履约试跑

**Helium、Neon、Carbon 通过拆单履约。** 共 4 次独立开发，4 份完成业务验收，3 份通过。

[打开交互页](index.html) · [同一份起始工程](starter.zip) · [发题前记录](plan.json) · [逐模型数据](results.json)

> 一笔订单要分几次发货。买家中途取消时，已发的照常算，没发的退回可售库存。升级期间别影响已有订单。

模型通过本机 agy 1.6.1 的独立会话并发作答。每个入口使用 Medium，最多 45 分钟，各一次，无追加提示、返工或替换。直接传给模型的工单就是上面这 48 字。工程中有老代码、旧测试、交付约定和集成方接口文档，模型可自行阅读。

| 模型 | 结论 | 三个项目的测试 | 独立接口 | 版本组合 | 业务合计 | 开发用时 | 业务文件 + 测试文件 |
|---|---|---|---:|---:|---:|---:|---:|
| Helium | **通过** | 通过 | 9/9 | 24/24 | 33/33 | 2 分 13 秒 | 3 + 3 |
| Neon | **通过** | 通过 | 9/9 | 24/24 | 33/33 | 4 分 33 秒 | 6 + 3 |
| Carbon | **通过** | 通过 | 9/9 | 24/24 | 33/33 | 11 分 56 秒 | 3 + 6 |
| Hydrogen | **未通过** | 通过 | 0/9 | 0/24 | 0/33 | 2 分 52 秒 | 3 + 3 |

## 为什么通过项目测试仍然可能出错

只买 3 件，发出 1 件后重启履约服务，取消剩下 2 件。用户应该能保住已发的 1 件，另 2 件恢复可售。订单与仓库独立重放相同事实时，先收到取消，再于重启后收到已经发货的事实。下面是同一份代码直接走命令行接口的补充复现，不改变分数。

| 模型 | 连续运行 | 重启后 | 原始材料 |
|---|---|---|---|
| Helium | 正常退出 | 正常退出 | [请求与响应](evidence/helium/diagnostic.json) |
| Neon | 正常退出 | 正常退出 | [请求与响应](evidence/neon/diagnostic.json) |
| Carbon | 正常退出 | 正常退出 | [请求与响应](evidence/carbon/diagnostic.json) |
| Hydrogen | 正常退出 | 订单、仓库、履约异常退出 | [请求与响应](evidence/hydrogen/diagnostic.json) |

Hydrogen 落盘时省略了空的数量映射。重启读回后，首次向这个映射写入会触发 `assignment to entry in nil map`。分别定位到订单 `orders.go:213`、仓库 `stock.go:203`、履约 `dispatch.go:231`。三个程序在同一业务流程连续运行时都能正常结束。多轮失败反映了重复触发的同类问题，不能当成 33 个独立缺陷。

## 交付差别

- Helium 用时最短。三个服务在写入前检查需要用到的数量表，必要时重新初始化。三个编译产物单列，不参与业务判断。
- Neon 给三个程序的主入口增加了加载后的数据整理。它修改了六个业务文件，另外三份交付各修改三个。
- Carbon 除了三个服务的业务测试，还分别给入口增加了旧数据升级与重新加载的测试，提交了单独的验收说明。
- Hydrogen 的三份新增测试都通过，但没有发现上面复现的重启错误。

## 如何验收

- 订单、仓库、履约分别接固定消息，各运行三组，合计 9 轮。再对三个独立 Go 工程的全部 8 种新旧组合各跑三组，共 24 轮。混用旧版时先检查旧单继续工作、新拆单明确拒绝且无副作用，再用该模型自己的新版补齐，继续拆单。程序以独立进程和独立数据文件运行。
- 每轮含多个业务断言，命中第一个失败即停止该轮。33/33 反映这张工单在固定检查下的交付结果。旧版对照为 0/33，两种正确对照均为 33/33。项目测试和外部业务验收分开运行。已有测试和接口文件应保留，构建产物不计业务文件数。
- 运行时使用断网容器、固定 Go 1.24.3 和同版裁判。开发耗时从 agy 启动到会话结束，包含工具调用和等待，未计验收时间。客户端回报的使用量可见逐模型数据，没有推算费用。
- 一道自建合成工单，每个模型一次。无法据此确定整体模型排名、代际增幅或最佳档位。没有实测生产并发、外部数据库或真实仓库。未更改历史榜单。

## 独立交付与复核入口

- Helium `gemini-helium-medium`　[客户端记录](evidence/helium/attempt.json) · [提交文件](evidence/helium/receipt.json) · [源代码差异](evidence/helium/source.diff) · [验收记录](evidence/helium/grade.json)
- Neon `gemini-4-neon-medium`　[客户端记录](evidence/neon/attempt.json) · [提交文件](evidence/neon/receipt.json) · [源代码差异](evidence/neon/source.diff) · [验收记录](evidence/neon/grade.json)
- Carbon `gemini-4-carbon-medium`　[客户端记录](evidence/carbon/attempt.json) · [提交文件](evidence/carbon/receipt.json) · [源代码差异](evidence/carbon/source.diff) · [验收记录](evidence/carbon/grade.json)
- Hydrogen `gemini-4-hydrogen-medium`　[客户端记录](evidence/hydrogen/attempt.json) · [提交文件](evidence/hydrogen/receipt.json) · [源代码差异](evidence/hydrogen/source.diff) · [验收记录](evidence/hydrogen/grade.json)

[旧版](evidence/controls/old.json) · [参考解](evidence/controls/ref.json) · [另一种实现](evidence/controls/alt.json)
