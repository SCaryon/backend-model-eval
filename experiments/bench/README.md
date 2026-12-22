# 后端四题评测

同一条命令可以让 Codex、agy 独立作答，再用断网 Docker 验收。也可只验已有 Go 工程。无需安装 Python 或 Node 第三方包。以下命令都在项目根目录执行。

## 第一次使用

本机验证环境为 macOS arm64、Python 3.9、Go 1.24.3、Node 23、Docker Linux arm64、Codex CLI 0.179.0 和 agy 1.6.2。准备好 Go、Python 3.9 或更新版本、Docker、Node 20 或更新版本，以及系统 unzip。运行本机竞态自检还需要 C 编译器。

先启动 Docker。若本机没有固定版本的镜像，首次使用前拉取一次。评分阶段只使用本机镜像，容器禁止联网。

```sh
docker pull golang:1.24.3-bookworm@sha256:29d97266c1d341b7424e2f5085440b74654ae0b61ecdba206bc12d6264844e21
python3 experiments/bench/cli.py check
python3 experiments/bench/cli.py calibrate --out .local/calibration
```

校准只运行题库参考实现，不调用模型。打开 `.local/calibration/index.html` 查看结果。单题校准可加 `--task ledger-audit`。每次指定新的输出目录，省略 `--out` 会在 `.local/bench-runs/` 下自动创建带时间戳的目录。

## 已有代码直接评分

将候选人拿到的 `starter.zip` 解压并保留工程结构。交付目录的第一层应有 `go.mod`、`BOUNDS.md` 和 `TASK.md`。以下示例复用校准生成的对账工程，全程不消耗模型额度。

```sh
python3 experiments/bench/cli.py grade ledger-audit .local/calibration/job-01/submission --out .local/grade-one
python3 experiments/bench/cli.py replay .local/calibration --out .local/rechecked
```

`grade` 可以换成表中任一题号和对应的单份交付。复验会校对原工单、裁判和交付文件摘要，逐项比较结果。若历史题包已升级，应切回对应版本或使用当时的独立项目包。

## 正式评测

需要对应客户端处于已登录状态。默认在 PATH 中寻找 `codex` 和 `agy` 或 `antigravity`。可用 `CODEX_BIN`、`AGY_BIN` 指定完整可执行文件路径。仓库里的本机工具配置也可复用。工具配置只保存程序路径。无需复制账户目录。模型名以账号实际可用列表为准。

先预览调用次数，再校验客户端登录和运行环境。下列两条命令都不调用模型作答。示例为 2 个模型、2 道题、4 次作答。可重复指定 `--task` 或 `--model`。不指定题目时使用全部四题。

```sh
python3 experiments/bench/cli.py plan --task ledger-audit --task csms-ghost --model codex:gpt-6.2-astra --model agy:gemini-4-neon-medium
python3 experiments/bench/cli.py check --model codex:gpt-6.2-astra --model agy:gemini-4-neon-medium
```

**只有 run 会消耗模型作答额度。** 每个组合一次，限时 45 分钟，默认 Medium，默认 4 路并发。更改 `--effort` 时 agy 型号后缀也要对应档位。每份代码封存后即进入串行评分队列，便于控制性能测试相互干扰。建议比较时固定硬件、并发数和机器负载。

```sh
python3 experiments/bench/cli.py run --task ledger-audit --task csms-ghost --model codex:gpt-6.2-astra --model agy:gemini-4-neon-medium --effort medium --jobs 4 --out .local/trial
```

每次作答只发起始包。使用一次性工作区和独立客户端历史，继承登录授权，禁用记忆、外部检索和其他助手。限制仅作用于评测进程。未回报实际型号的提交会明确标记为按请求型号列示。已公开的测试用例可以复现，无法证明服务端从未接触过相似代码。严格盲测请另行保存未公开的用例。

## 如何读结果

| 题号 | 考察内容 | 档位与 AC |
|---|---|---|
| `ledger-audit` | 三方账本、退款尾差和异步延迟 | 0 至 4 档。全部 57 组和峰值账本正确才算 AC。性能超预算可保留第 3 档。峰值结果错也保留业务第 3 档，但判未通过 |
| `csms-ghost` | 约 2.4 万行充电平台的会话串单、慢推送和实时上报 | 0 至 3 分。三项全过才算 AC |
| `lsm-quant` | 磁盘 KV、持久化、区间聚合和内存预算 | 0 至 4 档。第 1 档起算 AC，更高档位衡量性能 |
| `raft-kv` | 选主、日志、快照和故障下的一致性 | 0 至 4 级。四关及一致性检查均过才算 AC |

`index.html` 默认显示一张榜单，可按客户端或型号筛选。按通过题数排名，同分并列，任一无效或未完成的组合暂不排名。档位保留各题独立含义，不相加。校准结果单独标识。

- `plan.json` 记录题包、裁判、发题程序摘要和运行配置。`scores.json` 保存榜单及逐题结果。
- 每个 `job-*` 目录保留交付副本、文件摘要和 `grade.json`。正式作答另有请求、尝试和去敏事件记录。对外分享前检查交付内容及诊断日志。
- 退出码 0 表示全部通过，1 表示有有效交付未通过，2 表示出现无效运行、前置检查失败或复验差异。不会自动重发题目。

## 维护者自检

```sh
python3 -B experiments/bench/test_cli.py
python3 experiments/bench/cli.py selftest
```

第一条使用本地模拟客户端验证发题隔离和汇总。第二条运行每道题的参考实现与缺陷对照，使用本机 Go 工具链和环回套接字。两者均不调用模型。正式评分使用 `grade`、`calibrate`、`run` 或 `replay`。打包时保留 `experiments/csms-parking/starter.zip`，充电串单校准需要这份干净基线。

## 导出独立项目

```sh
python3 -B experiments/bench/package.py output/后端四题评测项目.zip
```

导出到新路径。解压后从根目录执行上述命令。压缩包只收录运行依赖、四个题包及校准材料，文件摘要见 `sha256.json`。不要把整个项目交给参评模型，`run` 会单独解压题包并隐藏裁判和参考实现。
