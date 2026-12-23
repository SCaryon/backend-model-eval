# 国产模型接入与十题榜

[Issue #2](https://github.com/SCaryon/backend-model-eval/issues/2) 的统一作答端使用 OpenCode 1.19.6。当前十题按各题原有规则验收，从统一的正式题库读取题面、起始包与裁判摘要。老订单题的双文件约束仅对 compat 生效。

## 首次配置

在仓库根目录运行。先按运行手册准备 Docker 和指定的 Go 镜像。安装器从 npm 下载适合 Docker 架构的 Linux 二进制，校验固定 SHA-512，在本地编译标准库转发程序，保存到被 Git 忽略的 `.local/opencode/1.19.6`。无需全局安装或登录 OpenCode。

```sh
python3 -B experiments/bench/install_opencode.py
```

百炼使用北京地域按量密钥，读取 `DASHSCOPE_API_KEY`，未设置则读取 `~/.config/backend-model-eval/dashscope.key`。方舟按量服务使用 `ARK_API_KEY` 或同目录的 `ark.key`。Agent Plan 使用下方的独立配置。密钥文件只放一行，权限设为 0600，父目录建议 0700。不要把密钥写到仓库、命令行参数、题面或配置快照中。

## 方舟 Agent Plan

[方舟官方 OpenCode 配置](https://console.volcengine.com/ark/region%3Acn-beijing/docs/agent-plan-personal-opencode)使用专属地址 `https://ark.cn-beijing.volces.com/api/plan/v3`。本项目通过 OpenCode 作答，宿主机为隔离容器转发该工具的请求。只使用 `ARK_AGENT_PLAN_API_KEY` 或 `~/.config/backend-model-eval/ark-agent.key`，不读取按量密钥，不回退按量地址，不使用自动路由。适用范围以对应套餐支持的 OpenCode 场景为准。

下列两条命令不发题。`check` 只核对本机密钥和运行环境，不向套餐发送通用模型列表请求。需要实测时按用户指定范围将 `plan` 换成 `run`。套餐按额度抵扣，不传 `--prices` 或 `--budget-cny`，人民币估算留空。

```sh
python3 -B experiments/bench/cli.py plan --model opencode:ark-agent/doubao-seed-2.1-pro --task ledger-audit --board
python3 -B experiments/bench/cli.py check --model opencode:ark-agent/doubao-seed-2.1-pro --task ledger-audit
```

模型请求名为 `doubao-seed-2.1-pro`，最高档 `high`。服务端可能返回已核验版本 `doubao-seed-2-1-pro-260915`。保留原始回报名，只接受这一版本或精确请求名。其他版本须重新核对。

## 豆包截断续写

豆包 Seed 2.1 Pro 的方舟 Agent Plan 和方舟按量入口都支持续写。两种入口始终分开。只有上游明确以 `finish_reason=length` 结束、流已完整关闭、用量齐全且型号与会话均通过校验时，才使用 OpenCode 的 `--session` 在原容器内继续。续写告知发生截断，要求继续原任务，提示长内容分多次写入。首轮题面保持不变，续写不带业务或验收提示。截断回复中的工具调用整组丢弃，即便某段参数碰巧已经能解析，也不会执行。此前已完成的写入仍在工作区中。

- 一次作答最多自动续写 2 次，仍只有一个题格、一份交付、一段连续的 45 分钟计时。`plan.json` 的 `maxContinuations` 为上限，`attempt.json` 的 `continuations` 为实际次数。`events.jsonl` 的 `continuation` 只记录序号、触发类型和时间，不写会话原始 ID。
- 续写可能增加上游请求和费用或消耗套餐额度。每次请求累计到原有用量，原有请求和金额预算不重置。`plan` 中的作答次数按题目和模型组合计算。
- 最后一条回复必须正常结束且客户端成功交卷。连续截断超过上限时保留 `output-limit`。会话变化、预算不足、用量缺失或超时不会自动另起一题。旧版中断后已销毁的容器无法找回。
- 两次续写用完仍发生截断，且模型、会话和计量正常时，评测器会在清理前保存有变化的工作区。仅在本机 `job-*/draft/`、`draft-files.json` 中保留已经落盘的文件与摘要。`attempt.json` 的 `draftSaved` 记录是否成功保存。草稿不作为正式提交，不自动评分或公开。
- 其他型号的截断策略不变。普通完成、传输中断和服务错误都不会被当作截断续写。

## 型号与计量

下表列出默认档位。可用 `型号@档位` 显式选择已核验的其他档位，不自动降档或切换模型。`--effort` 仅控制 Codex 和 agy。切换型号前需复核上架情况、思考档位、计费与回归用例，修改 `opencode_meter.py` 的 `FRONTIER`。

| --model | 默认档 | 每百万 Token 估价，元（输入 / 缓存命中 / 含思考的输出） |
|---|---|---|
| `opencode:bailian/qwen4-max` | xhigh | 10 / 10 / 30，缓存按未打折输入价保守估计 |
| `opencode:bailian/deepseek-v4.1-flash-1214` | max | 2 / 0.04 / 8，按忙时估计 |
| `opencode:bailian/deepseek-v4-pro-0813` | max | 9 / 0.9 / 27，按 Pro 旗舰忙时价 |
| `opencode:bailian/glm-5.4` | max | 8 / 1.6 / 28 |
| `opencode:bailian/kimi-k3.1-pro` | max | 13 / 1.3 / 68 |
| `opencode:bailian/MiniMax/MiniMax-M4` | max | 5 / 0.3 / 20 |
| `opencode:ark-agent/doubao-seed-2.1-pro` | high | Agent Plan 专属密钥，按套餐额度抵扣 |
| `opencode:ark/doubao-seed-2-1-pro-260915` | high | 需另配方舟密钥及当前适用的价格 |

单型号可用 `--prices 输入价 缓存命中价 输出价` 覆盖估算。计价按未命中输入、命中输入和完整输出三部分求和。忽略免费额度、促销、时段及实际结算差异，请以账单为准。可查阅[百炼价格](https://help.aliyun.com/zh/model-studio/model-pricing)、[缓存计价](https://help.aliyun.com/zh/model-studio/context-cache)、[千问思考强度](https://help.aliyun.com/zh/model-studio/qwen4-max)、[深度思考](https://help.aliyun.com/zh/model-studio/deep-thinking)、[DeepSeek](https://help.aliyun.com/zh/model-studio/deepseek-api)、[Kimi](https://help.aliyun.com/zh/model-studio/kimi-api)和[方舟参数表](https://console.volcengine.com/ark/region%3Acn-beijing/docs/model-parameter-support)。

## 显式选择档位

下列命令只预览 30 份作答，不请求推理。Kimi K3.1 Pro 和 MiniMax M4 可选 `@medium`，DeepSeek V4.1 Flash 1214 可选 `@high`。根据 [DeepSeek 的档位说明](https://api-docs.deepseek.com/guides/thinking_mode/)，其 Medium 请求会映射为 High，所以本项目拒绝把 1214 登记成 Medium。MiniMax 需要先在北京区模型广场开通[文本模型直供服务](https://help.aliyun.com/zh/model-studio/minimax-api-by-minimax)。

```sh
python3 -B experiments/bench/cli.py plan --suite ten --jobs 9 --board \
  --model opencode:bailian/deepseek-v4.1-flash-1214@high \
  --model opencode:bailian/kimi-k3.1-pro@medium \
  --model opencode:bailian/MiniMax/MiniMax-M4@medium
```

## 验证与发题

`plan` 完全离线。`check` 验证 Docker、二进制和题包，查询百炼模型列表，方舟只检查密钥存在。模型列表可见不保证实际调用一定有权限。

```sh
python3 -B experiments/bench/cli.py plan --model opencode:bailian/qwen4-max --suite ten --board
python3 -B experiments/bench/cli.py check --model opencode:bailian/qwen4-max --suite ten
```

下面的 `run` 会产生按量调用。每个组合一次，单题限时 45 分钟。OpenCode 默认串行。用 `--jobs 9` 可让同一批次最多九份工单同时作答，谁先交卷就先进入串行验收。增加并发不会增加题数或轮数，实际吞吐受机器负载和厂商限流影响。默认不设金额或请求次数上限，发送给上游的请求不附加输出 Token 限制。服务端仍有自身上限。可选 `--max-requests` 限制单题请求数，`--budget-cny` 按估算费用预留单次输入和最多 12,288 个输出 Token。显式设置金额限制会压缩长推理可用空间，触顶未交付时记为无效。

```sh
python3 -B experiments/bench/cli.py run --model opencode:bailian/qwen4-max --task ledger-audit --board
```

- 可重复传入 `--model`。默认四题，指定 `--task` 时仅发所选题目。将上例的 `--task ledger-audit` 换为 `--suite ten` 可发全部十题。独立评测项目也包含全部十题和局域网榜。
- `--board` 将公开字段另存到 `.local/bench-board/`，仅合并同一正式题库的新作答。每个型号旁显示思考强度。单题也参加排名，未跑题目不计失败或验收进度。仅计每题首次有效交付，同题补测不会累计两次。每题满分 100 分，按总分降序、得分题累计作答毫秒升序排列，同分同用时并列。用量保留在本机作答证据中，榜单只展示分数、结果和用时。
- 三方对账和 Raft KV 统一使用 [测试文件导入复核](README.md)。复核保留原始文件、作答用时和初判记录。仅测试代码中的指定只读导入可以进入复核，仍需通过全部正式验收。
- 局域网榜从空榜开始，以当前题库的清单摘要区分批次。可用 `python3 -B experiments/bench/lan_board.py --snapshot .local/十题榜.html` 导出当前合并结果。批次的 `index.html` 仅列本批，`replay` 只复验已封存的有效提交，不重新调用模型。
- 每次作答只挂载临时题包和只读工具。Docker 禁用网络，模型请求经容器内回环地址和标准输入输出由宿主转发至固定地址。禁止检索外网、MCP、其他助手和跨目录读取。容器内允许本地离线终端命令（默认 `CGO_ENABLED=1`、`GOPROXY=off`，可按需进入子模块运行 `go build`、`go test -race ./...`、`gofmt`、`python3` 等，与 Codex/agy 保持对等）。
- 每个作答目录保留 `request.json`、去敏的 `events.jsonl` 和 `attempt.json`。仅使用服务端返回的实际型号。缺报标为 unreported，改派、会话更换、计量不完整或未成功恢复的输出截断标为 INVALID。用量以每次 API 返回为主，CLI 的 step_finish 仅用于核对，避免重复计算缓存和思考。不会把密钥、原始提示、工具正文或思考内容写入事件记录。

## 离线回归与旧协议

```sh
python3 -B experiments/bench/test_cli.py
BENCH_TEST_DOCKER=1 python3 -B experiments/bench/test_opencode.py
BENCH_TEST_DOCKER=1 python3 -B experiments/bench/test_opencode_resume.py
python3 -B experiments/bench/test_lan_board.py
```

Docker 集成用本地模拟响应驱动真实 OpenCode，故意交付未完成的实现，验证原生裁判可以判错。旧订单协议的入口保留在完整仓库的 `archive/compat/opencode.py`，独立十题包不含历史协议。
