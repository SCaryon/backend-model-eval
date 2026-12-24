# 评测框架维护指南

[首页](../README.md) · [命令参考](../experiments/bench/README.md) · [历史报告](../CURRENT.md)

## 一份交付经过什么

1. [CLI](../experiments/bench/cli.py) 按题目和型号生成计划。每个组合有独立目录。发题可并发，本批验收串行。
2. [注册表](../experiments/bench/registry.py) 将题号对应到题包、提示补充、最高分、验收程序和可选复核规则。[冻结清单](../experiments/bench/ten_tasks.json) 保存文件路径和摘要。只维护一套正式题包。
3. [Provider](../experiments/bench/providers.py) 配置、检查并启动客户端。每次只发一份起始包，核对完整提示摘要。agy 在批次内固定可执行文件。Codex 和 agy 正常交卷且通过模型、会话与隔离检查后，先封存 `submission/` 和 `files.json`，再核对客户端摘要。可在 `attempt.json` 中分别查看保存状态与计分资格。
4. [统一裁判](../experiments/bench/judging.py) 校验封存文件，运行注册的验收程序，核对退出码和分数，执行题目复核，再输出 `grade.json`。本地评分、模型作答、校准与复验共用这个入口。
5. [批次榜](../experiments/bench/scoreboard.py) 汇总结果。只有明确指定 `--board` 的新作答才向[局域网榜](../experiments/bench/lan_board.py)写出公开字段。

## 隔离边界

| 客户端 | 模型通信 | 作答环境 |
| --- | --- | --- |
| Codex | 登录后的 CLI 请求模型 | 独立配置和临时目录，工具网络权限关闭，禁用检索、记忆和插件 |
| agy | 使用本机登录，另建项目和会话 | 开启终端沙箱并检查启动日志，禁用 URL 和 MCP 工具。日志只能证明客户端确认启用了沙箱 |
| OpenCode | 宿主转发到指定模型服务 | 真实 CLI 在 Docker `--network none` 中运行，密钥留在宿主 |

普通验收容器使用 `--network none`。优惠券的服务联测需要访问 PostgreSQL 与 Redis，使用 Docker 内部网络。镜像和工具须提前安装。完全断开宿主外网时可以验收和复验已有交付，云模型无法生成新答案。

单次工具操作被拒后，客户端可以在原会话里纠正。agy 的执行前钩子以完整参数判断是否放行，失败事件可用同一会话的唯一拒绝证据核对截短命令。实际越界、隔离失效或证据不足时仍会阻止计分。详见[命令检查与私有记录](../experiments/bench/README.md#作答命令检查与私有记录)。

豆包收到明确的长度截断信号时，可在同一容器和会话中[续写至多两次](../experiments/bench/OPENCODE.md#豆包截断续写)。若仍被截断，已修改且通过检查的工程以本机草稿形式保留。草稿不会进入正式验收或排行榜。

## 历史路径为什么仍在使用

| 路径 | 当前职责 |
| --- | --- |
| [v191/runner](../v191/runner/) | 临时环境、命令检查、事件解析和文件摘要 |
| [v191/medium](../v191/medium/) | Codex 参数模板，按请求填入型号与档位 |
| [repo-triage](../experiments/repo-triage/sandbox.mjs) | Codex 与 agy 共用的解包、提示校验和子进程启动 |
| [backend-scope](../experiments/backend-scope/) | 拆单履约的旧版服务基线和业务断言 |
| [split-medium](../experiments/split-medium/isolate.py) | 启动隔离的订单、库存、履约进程，执行混部场景 |
| [field-r2](../experiments/field-r2/verify_delivery.py) | 在线迁移的文档变更校验和多规模验收 |

## 修改规则时

- 注册新题时，登记冻结输入和运行策略。注册表在启动时核对题号集合。已有验收程序可以复用，新格式只需适配到原生报告，保留各题的 AC 定义。
- 接入客户端时，在 Provider 表中注册配置、检查、启动实现。同时覆盖授权隔离、提示一致性、事件记录和归档摘要测试。
- Raft KV 允许自测使用正则表达式工具，只有初判全部命中允许的自测导入时才复核。对只读性能开关的复核限定在自测文件中，原交付须通过完整验收。拆单履约允许在根目录 README 末尾追加验收说明，题面明确禁止修改的文件仍受保护。保留初判、完整交付和复核证据。
- [复验校验](../experiments/bench/provenance.py) 从本地重建依赖列表，比较文件集合和摘要。缺少、增加或改动任一受检文件都会拒绝复验。使用原版本恢复，勿手改计划。摘要用于发现变化，不能证明归档来自可信发布者。


## 交付证据

[归档题交付检查](../experiments/bench/delivery.py)使用受信的 Go 解析程序读取测试声明，按模块、包和测试函数核对候选项目在容器内的测试结果。只解析提交的源码，不在宿主运行提交代码。新增测试与交付说明分别记录。分数先按原有业务基线换算，再按缺失项扣分。

[服务题检查](../experiments/bench/service_checks.py)单独处理预期的业务前置条件失败，保留容器和测试驱动异常。热点读取在写入收敛后单独测量并验证返回库存、读命令数和键命中数。修改交付检查或服务检查会更新评分摘要。

## 新题如何共用裁判

从[三轮独立评审](task-review.md)开始。每轮先收齐子 Agent 和 agy 的独立原文，再把常见问题交给另外的子 Agent。每个已复现的通用故障进[跨题回归](../experiments/bench/test_contract.py)，在各题的实际发题包上执行。

- [注册表](../experiments/bench/registry.py)由正式清单和各试题的 candidate.json 产生策略。普通试题开放本地 grade 和本地交付的 replay。仓库级试题还可通过显式的 --trial 走同一发题入口，实际发题前检查独立评审结果，单列本批榜单。正式发题、上榜与对外导出仍只读正式清单。试题加入评审前先运行其准备程序，生成内容寻址的起始包。缺包或摘要变化要重新准备，不能取可变的目录当成参赛基准。
- [收件](../experiments/bench/intake.py)核对原包、交付副本和构建依赖。原交付全量封存，只在构建副本中排除明确允许的产物。实际发题 ZIP 在打包时运行格式检查。每次验收前后都比对输入，成绩附上交付摘要和任务摘要。
- [Go 执行](../experiments/bench/go_checks.py)提供完整模块构建、入口构建、断网参数、自测命令和按包解析的测试终态。[交付证据](../experiments/bench/delivery.py)核对受保护回归与目标平台上执行的新增测试。多模块题保留各自的进程与数据库环境，复用相同构建和测试规则。
- [协议读取](../experiments/bench/wire.py)按整行限制响应时间，区分布尔值和数字。业务错误交由各场景记录，真实运行环境故障单列。服务题不得复用其他交付留下的二进制或阶段结果。
- [真实仓库适配器](../experiments/bench/repository.py)用不可变镜像构建目标程序，并交给仓库之外的 HTTP 客户端验收。交付可自由更改，固定对照、运行环境与裁判单独冻结。每个验收组使用独立服务和临时数据库，复验核对服务程序的摘要。
- [试题适配器](../experiments/bench/candidate.py)处理当前独立 Go 服务类型。题目定义可编辑范围、业务组、入口及环境，提供只接收可执行文件路径的 business.verify。已有题的性能与混部场景保留各自业务适配。新增类型时先扩展公共能力，不复制 CLI。
- [统一判分](../experiments/bench/scoring.py)要求通过报告存在全部必要证据。结果为未通过时不能得 100 分。基线、AC 条件及性能档位仍按题目解释。复验比对首次交付、运行编号、客户端身份、汇总、原始判定和逐项结果。发生过差异的复验不能作为新的无差异基线。摘要用于识别变化，不是来源签名。

在仓库根目录执行以下维护者测试。Docker 测试使用临时目录和本地镜像。新题包未准备好时，先按试题说明准备。不要因为未发题就把它从检查范围移除。

```sh
BENCH_TEST_DOCKER=1 python3 -B -m unittest discover -s experiments/bench -v
python3 -B experiments/review/test_rounds.py -v
```
