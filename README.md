# 后端模型评测

用十个 Go 工程测试模型能否修复线上故障、完成存量需求，并在并发、故障和资源限制下保持业务正确。支持 Codex、agy（Gemini、Claude）和 OpenCode。

[运行手册](experiments/bench/README.md) · [OpenCode 接入](experiments/bench/OPENCODE.md) · [架构与维护](docs/architecture.md) · [历史报告](CURRENT.md)

## v2.2.0 题库与判分

[十题复查与修复结果](reports/ten-v2.2.0/README.md) · [35 份验收对照](reports/ten-v2.2.0/compare.csv)

本版采用每题 100 分的评分规则，修复了交付物、自测、服务异常和多模块验收中的误判。下方历史榜单保留原版本的通过数，旧成绩不计入新榜。

## 历史十题成绩

[2026 年 12 月 23 日联合榜与逐题分析](reports/ten-20261223/README.md) · [逐题 CSV](reports/ten-20261223/results.csv) · [离线交互榜单](reports/ten-20261223/leaderboard.html) · [评测器 v2.1.1](https://github.com/SCaryon/backend-model-eval/releases/tag/v2.1.1)

本期收录 14 个模型。GPT-6.2 Astra、GPT-6.3 Astra、GPT-6.2 Sol 和 Gemini 4 Neon 均通过十题。联合榜标明各模型已判定的题数，单题对比只统计十题均已判定的模型。下载 HTML 后可在浏览器中离线筛选和回放。

## 先看一道题

在仓库根目录运行。第一条命令只读本地题库，第二条检查 Docker、Go 和客户端登录。两条都不发题。

```sh
python3 -B experiments/bench/cli.py plan --task ledger-audit --model codex:gpt-6.3-astra
python3 -B experiments/bench/cli.py check --task ledger-audit --model codex:gpt-6.3-astra
```

确认计划后，将第一条命令的 `plan` 换成 `run` 会产生 **1 次真实作答**。每份限时 45 分钟。默认选前四题，完整十题显式使用 `--suite ten`。加 `--board` 发布成绩，判题和复核规则保持一致。

没有模型账号也可以[用参考实现校准、验收本地交付](experiments/bench/README.md#第一次使用)。

## 十道题测什么

| 工程 | 题号 | 验收重点 |
| --- | --- | --- |
| 三方对账 | `ledger-audit` | 跨日入账、退款尾差、异步延迟与峰值处理 |
| 充电串单 | `csms-ghost` | 定位会话串单，隔离慢推送 |
| 磁盘 KV | `lsm-quant` | 内存上限、持久化、范围查询 |
| Raft KV | `raft-kv` | 选主、快照、故障恢复与线性一致性 |
| 充电占桩 | `csms-parking` | 在线调价、账单和红冲 |
| 优惠券 | `coupon-chaos` | 分摊、退货和并发重试 |
| 外卖履约 | `takeout` | 迟到响应和双实例接管 |
| 拆单履约 | `split` | 分批发货、取消和新旧版本混部 |
| 在线迁移 | `move` | 多模块升级、历史数据与切回 |
| 遗留对账 | `B` | 交班结算、协议回放与原业务回归 |

## 怎么读成绩

打开 `.local/bench-runs/<批次>/index.html` 看本批结果，逐题判定与得分拆解在 `job-*/grade.json`。新版评测采用**每题满分 100 分（十题总分 1000 分）的基线归一化打分制**：合规/编译失败计 **0 分**，零改动起始工程归一化后计 **0 分**，全项达标计 **100 分**；**INVALID** 表示此次结果不可用于比较。榜单按**总分降序、得分题累计作答毫秒升序**排名，并同时校验题库摘要与评分规则摘要防止跨版本混榜（历史 2026-12-23 报告页保留当时二元 AC 统计口径）。比较时一起看有效交付数。

模型推理需要访问对应服务。作答工具受各客户端沙箱约束，裁判在无外网的 Docker 环境验收。只有单题起始包交给模型。详见[隔离边界与复验](docs/architecture.md)。

## 目录导航

| 想做什么 | 从哪里开始 |
| --- | --- |
| 发题、评分、复验、导出独立包 | [experiments/bench](experiments/bench/README.md) |
| 查题包、裁判和客户端依赖 | [工程地图](docs/architecture.md) |
| 查早期代码、冻结数据、专题报告 | [历史索引](CURRENT.md) |
