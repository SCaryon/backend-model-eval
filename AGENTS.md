# 后端模型评测

## Codex、Gemini 与国产模型共用的评测流程

从项目根目录运行 `python3 -B experiments/bench/cli.py`。先看[通用运行说明](experiments/bench/README.md)和[OpenCode 接入说明](experiments/bench/OPENCODE.md)。统一使用[正式十题清单](experiments/bench/ten_tasks.json)发题，只统计这套题的新作答。题面简化后交付预期和验收标准保持不变。

| 作答端 | `--model` 示例 | 登录与思考强度 |
|---|---|---|
| OpenAI Codex | `codex:gpt-6.3-astra` | 使用已登录的 `codex`，可指定 `CODEX_BIN`。默认 `--effort medium` |
| Google Gemini | `agy:gemini-4-neon-medium` | 使用已登录的 `agy` 或 `antigravity`，可指定 `AGY_BIN`。型号后缀须匹配 `--effort` |
| 国产模型经 OpenCode | `opencode:bailian/qwen4-max` | 百炼北京按量 API。豆包使用方舟 Agent Plan 的 `opencode:ark-agent/doubao-seed-2.1-pro`（High），不自动改走按量入口。只用前沿旗舰及各自最高思考档，程序自动选择，`--effort` 对它们无效 |

型号以当前可用清单为准。国产模型的完整 ID、大小写与最高档见 [opencode_meter.py 的 FRONTIER](experiments/bench/opencode_meter.py)，包含千问、DeepSeek、GLM、Kimi、MiniMax 和豆包。遇到型号不可用或回报不符时明确说明，不静默换模型或降档。

1. **先确定范围。** 按用户指定的题目、型号和轮数执行。单题显式传 `--task`，省略题目默认发四题。可重复传 `--task` 或 `--model`。用 `plan` 离线核对组合、作答次数和并发数，单题重跑不要扩成全套。
2. **检查环境。** 用相同型号和题目执行 `check`，检查 Docker、固定 Go 镜像和客户端授权。百炼会查询可见模型列表，不发题。OpenCode 缺失时运行 `python3 -B experiments/bench/install_opencode.py`。复用 `DASHSCOPE_API_KEY` 或 `~/.config/backend-model-eval/dashscope.key`。方舟 Agent Plan 读取 `ARK_AGENT_PLAN_API_KEY` 或同目录的 `ark-agent.key`，不传 `--prices` 或 `--budget-cny`。仅在明确使用方舟按量服务时，才用 `opencode:ark/型号`、`ARK_API_KEY` 或 `ark.key` 和对应价格参数。不得打印密钥、写入仓库或传给答题容器。
3. **执行作答。** 用户要求实测时，说明作答次数，再用 `run` 执行。每个组合一个独立会话，正常限时 45 分钟。国产模型默认串行，不额外设置金额、请求次数和单次输出限制。只发该题起始包，不给裁判、参考实现、历史提交或其他模型答案。
4. **验收与汇报。** 入口自动封存提交并在断网 Docker 中验收。默认输出到 `.local/bench-runs/` 下的新目录。查看 `scores.json`、`job-*/attempt.json` 和 `job-*/grade.json`，有复核时对照初判和复核证据。用户只要求复验已有交付时使用 `replay 批次目录`，不再发题。默认汇报模型、思考档位、结果和作答用时，费用及 Token 留在本机记录中。

## 常用命令与上榜

以下示例只预览或检查，不调用模型作答。三种客户端都支持全部十题和 `--board`，同批可混合客户端。

```sh
# 三个客户端同做一题，预览 3 份作答
python3 -B experiments/bench/cli.py plan --task ledger-audit --model codex:gpt-6.3-astra --model agy:gemini-4-neon-medium --model opencode:bailian/qwen4-max --effort medium

# 国产模型单题上榜，预览 1 份作答
python3 -B experiments/bench/cli.py plan --task ledger-audit --model opencode:bailian/qwen4-max --board
python3 -B experiments/bench/cli.py check --task ledger-audit --model opencode:bailian/qwen4-max
```

实测时将对应预览命令的 `plan` 换成 `run`，保留其他参数。`check` 不接收 `--board`。仅在用户要求完整十题时，将单题参数替换为 `--suite ten`。

`--board` 把结果写入 `.local/bench-board/`，由 [lan_board.py](experiments/bench/lan_board.py) 按正式题库摘要与评分规则摘要双校验读取。单题也上榜，未跑题目不算失败。同型号、同档、同题只计首次有效交付。模型名旁标注实际思考档位。每题采用基线归一化百分制（满分 100 分，总分 1000 分），按总分降序、得分题累计作答毫秒升序排名。保留其他会话正在写入的批次，不手改成绩。需要离线联合榜时运行 `python3 -B experiments/bench/lan_board.py --snapshot output/十题联合榜.html`。
