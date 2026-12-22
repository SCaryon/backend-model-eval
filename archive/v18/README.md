# 后端模型评测 v1.8.0

[本轮结果](../reports/bench-180/README.md) · [离线交互报告](../reports/bench-180/index.html) · [当前题库](../CURRENT.md) · [发题前冻结的协议](protocol.md)

两道工单分别测试离线文件在任意分片下的恢复，以及并发导出时的资源约束。两题共用初始工程、公开业务接口和 823 个旧功能检查点。每份开发均在新目录运行，不会继承另一题的改动。原有中断恢复与重放回执仍在常规题单内。

| 工单 | 开发材料 | 独立验收 |
|---|---|---|
| F-803 | [任务](tasks/stream/TASK.md) · [输入协议](tasks/stream/docs/tape.md) | [主机预期](business/stream.mjs) · [短读和回调观测](business/scan.go.txt) |
| P-801 | [任务](tasks/perf/TASK.md) · [公开负载](tasks/perf/internal/loadtest/work.go) | [内容与性能核验](business/load.mjs) · [分页验收](business/perf.mjs) |

## 复算

从仓库根目录运行。已验证环境为 Node 23.11，依赖内建的 zlib.crc32。下列入口均不会调用模型、启动新容器或访问网络。

| 命令 | 作用 |
|---|---|
| `bash v18/local.sh` | 列出常规题和校准题 |
| `bash v18/local.sh history` | 复算常规题保留四项后的检出数 |
| `bash v18/local.sh status` | 显示开发和匿名验收计数 |
| `bash v18/local.sh check` | 根据提交、匿名结果和档位对应表复算两题判断，重建并逐字核对报告 |
| `bash v18/local.sh full` | 在含原始输出的完整包内，逐个核验构建来源、容器配置与输入，重判结果并核对报告 |

源码中的 [校验表](../reports/bench-180/sha256.txt)覆盖本轮提交、程序及报告。[运行记录校验表](../reports/bench-180/evidence.sha256)对应完整包内的压缩记录。完整包只需解压到新目录即可复算。保留原始事件摘要，避免包含对话、绝对工作目录和凭据。运行记录和模型交付文件属于待核验材料，复算时只读取，不执行模型代码。

## 版本衔接

[冻结输入](../runs/bench-180/inputs.json)记录两个项目、编译和负载参数、数据摘要、模型配置及每份作业，分发和验收分别通过 [开发收集器](pilot/collect.mjs) 与 [匿名判定](pilot/evaluate.mjs)。性能数据和四项测试检出分开报告。所有题目难度条件由 [独立判定代码](pilot/gate.mjs) 计算，未读模型标识。

v1.7 曾把项目首页 CURRENT.md 纳入自身校验表。v1.8 更新题库入口时，只同步该表的 CURRENT.md 一行，原入口和原校验表一同保存在 [历史快照](../history/v1.7.0-index.json.gz)。旧题代码、评测数据和报告正文保持不变。
