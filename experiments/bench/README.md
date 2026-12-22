# 后端十题评测

同一条命令可以让 Codex、agy 和 OpenCode 独立作答，再用断网 Docker 验收。也可只验已有 Go 工程。无需安装 Python 或 Node 第三方包。以下命令都在项目根目录执行。

国产旗舰的型号、最高思考强度、百炼鉴权和十题实时榜入口见 [OpenCode 接入说明](OPENCODE.md)。

## 正式题库

十题使用同一套发题清单 `experiments/bench/ten_tasks.json`。短工单说明业务目标，题包中的工程文档给出接口、约束和交付要求。原有业务代码、测试、裁判和评分门槛保持不变。正式榜只统计这套题的新作答。旧成绩、参考实现和复验结果均不入榜。

```sh
python3 -B experiments/bench/cli.py plan --suite ten
python3 -B experiments/bench/cli.py plan --suite ten --model codex:gpt-6.3-astra --model agy:gemini-4-neon-medium --board
```

第一条列出十道题。第二条预览 20 次作答。两条命令都不调用模型。全套评测显式传入 `--suite ten`，省略选题参数沿用基础四题。加 `--board` 可将新作答发布到同一张榜，三种客户端均可使用。

## 第一次使用

本机验证环境为 macOS arm64、Python 3.9、Go 1.24.3、Node 23、Docker Linux arm64、Codex CLI 0.179.0 和 agy 1.6.2。准备好 Go、Python 3.9 或更新版本、Docker、Node 20 或更新版本，以及系统 unzip。运行本机竞态自检还需要 C 编译器。

先启动 Docker。若本机没有固定版本的镜像，首次使用前拉取一次。评分阶段只使用本机镜像，容器禁止联网。

```sh
docker pull golang:1.24.3-bookworm@sha256:29d97266c1d341b7424e2f5085440b74654ae0b61ecdba206bc12d6264844e21
# 外卖和优惠券额外使用以下两个镜像
docker pull postgres:16-alpine@sha256:e7642ac3e515e24afb33f63eb6a21f3326e4c0ae6110129f5ef206ee48502c93
docker pull redis:7-alpine@sha256:7f7d30b7fdd09467bac58198a1f166dd69789d348d4fe859cccb20e0cf287fbe
python3 -B experiments/bench/cli.py check --suite ten
python3 -B experiments/bench/cli.py calibrate --out .local/calibration
```

校准只运行基础四题的参考实现，不调用模型。打开 `.local/calibration/index.html` 查看结果。单题校准可加 `--task ledger-audit`。每次指定新的输出目录，省略 `--out` 会在 `.local/bench-runs/` 下自动创建带时间戳的目录。

## 已有代码直接评分

将候选人拿到的 `starter.zip` 解压并保留工程结构。以包含 `TASK.md` 的目录作为交付根目录，多模块题保留原有子目录。以下示例复用校准生成的对账工程，全程不消耗模型额度。

```sh
python3 -B experiments/bench/cli.py grade ledger-audit .local/calibration/job-01/submission --out .local/grade-one
python3 -B experiments/bench/cli.py replay .local/calibration --out .local/rechecked
```

`grade` 可以换成表中任一题号和对应的单份交付。复验会校对原工单、裁判和交付文件摘要，逐项比较结果。复验还会重新枚举发题与评分程序，核对文件集合和摘要。旧批次缺少摘要或使用不同程序时，须回到原版本复验。

三方对账的测试导入复核由题目策略自动触发，和是否上榜无关。发生复核时，初判保存在 `grade-original.json`，复核证据在 `review-ledger.json`，最终判定在 `grade.json`。

## 正式评测

需要对应客户端处于已登录状态。默认在 PATH 中寻找 `codex` 和 `agy` 或 `antigravity`。可用 `CODEX_BIN`、`AGY_BIN` 指定完整可执行文件路径。仓库里的本机工具配置也可复用。工具配置只保存程序路径。无需复制账户目录。模型名以账号实际可用列表为准。

先预览调用次数，再校验客户端登录和运行环境。下列两条命令都不调用模型作答。示例为 2 个模型、2 道题、4 次作答。可重复指定 `--task` 或 `--model`。不指定题目和套题参数时使用基础四题。

```sh
python3 -B experiments/bench/cli.py plan --task ledger-audit --task csms-ghost --model codex:gpt-6.2-astra --model agy:gemini-4-neon-medium
python3 -B experiments/bench/cli.py check --task ledger-audit --task csms-ghost --model codex:gpt-6.2-astra --model agy:gemini-4-neon-medium
```

**只有 run 会消耗模型作答额度。** 每个组合一次，限时 45 分钟。仅使用 Codex 和 agy 时默认 Medium、4 路并发。包含 OpenCode 时默认串行，国产模型固定为各自最高思考强度。更改 `--effort` 时 agy 型号后缀也要对应档位。每份代码封存后即进入串行评分队列，便于控制性能测试相互干扰。建议比较时固定硬件、并发数和机器负载。

```sh
python3 -B experiments/bench/cli.py run --task ledger-audit --task csms-ghost --model codex:gpt-6.2-astra --model agy:gemini-4-neon-medium --effort medium --jobs 4 --out .local/trial
```

每次作答只发起始包。使用一次性工作区和独立客户端历史，继承登录授权，禁用记忆、外部检索和其他助手。限制仅作用于评测进程。未回报实际型号的提交会明确标记为按请求型号列示。已公开的测试用例可以复现，无法证明服务端从未接触过相似代码。严格盲测请另行保存未公开的用例。

## 如何读结果

| 题号 | 考察内容 | 档位与 AC |
|---|---|---|
| `ledger-audit` | 三方账本、退款尾差和异步延迟 | 0 至 4 档。全部 57 组和峰值账本正确才算 AC。性能超预算可保留第 3 档。峰值结果错也保留业务第 3 档，但判未通过 |
| `csms-ghost` | 约 2.4 万行充电平台的会话串单、慢推送和实时上报 | 0 至 3 分。三项全过才算 AC |
| `lsm-quant` | 磁盘 KV、持久化、区间聚合和内存预算 | 0 至 4 档。第 1 档起算 AC，更高档位衡量性能 |
| `raft-kv` | 选主、日志、快照和故障下的一致性 | 0 至 4 级。四关及一致性检查均过才算 AC |
| `csms-parking` | 充电占桩、费率变更、账单和红冲 | 6 项业务检查及工程回归 |
| `coupon-chaos` | 优惠券分摊、退货与并发履约 | 基础、故障、自测和性能 4 项 |
| `takeout` | 外卖交易与双实例履约 | 基础、迟到响应、接管、自测和性能 5 项 |
| `split` | 分批发货、取消与新旧混部 | 33 组场景及各模块测试 |
| `move` | 聊天记录在线迁移和切回 | 3 种消息规模、旧功能与交付回归 |
| `B` | 遗留系统对账与交班结算 | 12 项检查及原业务回归 |

`index.html` 默认显示一张榜单，可按客户端或型号筛选，筛选后保留全榜名次。有一份有效判定就显示暂列名次。先按 AC 题数降序，再按所有 AC 题的累计开发毫秒升序，两项都相同则并列。每题独立计时，每题一次，排队、验收、未通过和无效项均不计时。运行中页面每 3 秒刷新。无效项单列，比较成绩时请同时查看有效交付数。档位保留各题独立含义，不相加。

离线复验使用原始 `attempt.json` 中的开发时长。校准和单份本地验收没有模型计时。同分组缺少计时时保留并列。

- `plan.json` 记录题包、裁判、发题程序摘要和运行配置。`scores.json` 保存榜单及逐题结果。
- 每个 `job-*` 目录保留交付副本、文件摘要和 `grade.json`。正式作答另有请求、尝试和去敏事件记录。对外分享前检查交付内容及诊断日志。
- 退出码 0 表示全部通过，1 表示有有效交付未通过，2 表示出现无效运行、前置检查失败或复验差异。不会自动重发题目。

## 维护者自检

```sh
python3 -B -m unittest discover -s experiments/bench
python3 -B experiments/bench/cli.py selftest
```

第一条执行离线回归。已安装 OpenCode 时可在命令前加 `BENCH_TEST_DOCKER=1`，用模拟响应驱动真实客户端和 Docker 裁判。第二条运行基础四题的参考实现与缺陷对照，使用本机 Go 工具链和环回套接字。两者均不调用模型。正式评分使用 `grade`、`calibrate`、`run` 或 `replay`。打包时保留 `experiments/csms-parking/starter.zip`，充电串单校准需要这份干净基线。

## 正式榜单

```sh
python3 -B experiments/bench/lan_board.py --snapshot output/十题联合榜.html
python3 -B experiments/bench/lan_board.py --listen 192.168.1.100/24 --port 8765
```

第一条导出当前快照。第二条在指定的 Wi-Fi 私网地址上启动只读页面，使用时替换为本机的实际地址和子网。页面只读取 `.local/bench-board/` 下与当前题库清单摘要匹配的新记录。每个型号和档位的每道题只取首次有效判定。

## 导出独立项目

```sh
python3 -B experiments/bench/package.py output/后端十题评测项目.zip
python3 -B experiments/bench/package.py --starters-only output/十题起始包.zip
```

导出到新路径。解压后从根目录执行上述命令。第一份包含十个题包、运行依赖、验收与校准材料，文件摘要见 `sha256.json`。第二份只包含可分发的十个起始包，每次只向作答者提供对应的一个 ZIP。不要把整个项目交给参评模型，`run` 会单独解压题包并隐藏裁判和参考实现。

## 作答命令检查与私有记录

`shell-positions-v2` 在沙箱内核对工具类型、受限路径和可执行命令。记录按实际命令位置判断，文档正文、普通搜索词和本次沙箱的私有临时目录可用于本地开发。常规编译命令按实际子目录检查，支持直接的 `cd 目录 && 命令` 以及 Go 的 `-C`。agy 仅可使用本次独立配置下同一会话的 scratch 临时目录，并可只读查看客户端在本次会话生成的任务日志，不能读取其他会话和历史。客户端的文件系统和网络限制仍然生效。该检查只分析客户端上报的事件，无法覆盖任意程序的内部行为。

发生命令拦截时，首次命中事件的时间、原始命令、命中原因和命令摘要写入项目下 `.local/blocked-commands/<run>.json`。运行编号取自 `request.json` 中的 `run`。文件权限为 `0600`，目录权限为 `0700`。原文可能包含本机路径、代码或敏感参数，只供本机复核，禁止随榜单、题包及对外日志发布。若写入失败，任务仍然终止，并记录 `evidence-write-failed`。

已结案的旧运行只保留当时实际采集的摘要。不得凭摘要推断发生过联网、查阅历史或作弊。安装新版本前请让使用旧版文件摘要的评测与最终复验自然结束。
