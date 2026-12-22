# 国产模型接入与十题榜

[Issue #2](https://github.com/SCaryon/backend-model-eval/issues/2) 的统一作答端使用 OpenCode 1.19.6。当前十题按各题原有规则验收，从统一的正式题库读取题面、起始包与裁判摘要。老订单题的双文件约束仅对 compat 生效。

## 首次配置

在仓库根目录运行。先按运行手册准备 Docker 和指定的 Go 镜像。安装器从 npm 下载适合 Docker 架构的 Linux 二进制，校验固定 SHA-512，在本地编译标准库转发程序，保存到被 Git 忽略的 `.local/opencode/1.19.6`。无需全局安装或登录 OpenCode。

```sh
python3 -B experiments/bench/install_opencode.py
```

百炼使用北京地域按量密钥，读取 `DASHSCOPE_API_KEY`，未设置则读取 `~/.config/backend-model-eval/dashscope.key`。方舟使用 `ARK_API_KEY` 或同目录的 `ark.key`。密钥文件只放一行，权限设为 0600，父目录建议 0700。不要把密钥写到仓库、命令行参数、题面或配置快照中。

## 型号与计量

以下是本版冻结的旗舰及最高推理档。每次请求固定发送该档位，不自动降档或切换模型。`--effort` 仅控制 Codex 和 agy。切换型号前需复核上架情况、思考档位、计费与回归用例，修改 `opencode_meter.py` 的 `FRONTIER`。

| --model | 最高档 | 每百万 Token 估价，元（输入 / 缓存命中 / 含思考的输出） |
|---|---|---|
| `opencode:bailian/qwen4-max` | xhigh | 10 / 10 / 30，缓存按未打折输入价保守估计 |
| `opencode:bailian/deepseek-v4-pro-0813` | max | 9 / 0.9 / 27，按 Pro 旗舰忙时价 |
| `opencode:bailian/glm-5.4` | max | 8 / 1.6 / 28 |
| `opencode:bailian/kimi-k3.1-pro` | max | 13 / 1.3 / 68 |
| `opencode:bailian/MiniMax/MiniMax-M4` | max | 5 / 0.3 / 20 |
| `opencode:ark/doubao-seed-2-1-pro-260915` | high | 需另配方舟密钥及当前适用的价格 |

单型号可用 `--prices 输入价 缓存命中价 输出价` 覆盖估算。计价按未命中输入、命中输入和完整输出三部分求和。忽略免费额度、促销、时段及实际结算差异，请以账单为准。可查阅[百炼价格](https://help.aliyun.com/zh/model-studio/model-pricing)、[缓存计价](https://help.aliyun.com/zh/model-studio/context-cache)、[千问思考强度](https://help.aliyun.com/zh/model-studio/qwen4-max)、[深度思考](https://help.aliyun.com/zh/model-studio/deep-thinking)、[DeepSeek](https://help.aliyun.com/zh/model-studio/deepseek-api)、[Kimi](https://help.aliyun.com/zh/model-studio/kimi-api)和[方舟参数表](https://console.volcengine.com/ark/region%3Acn-beijing/docs/model-parameter-support)。

## 验证与发题

`plan` 完全离线。`check` 验证 Docker、二进制和题包，查询百炼模型列表，方舟只检查密钥存在。模型列表可见不保证实际调用一定有权限。

```sh
python3 -B experiments/bench/cli.py plan --model opencode:bailian/qwen4-max --suite ten --board
python3 -B experiments/bench/cli.py check --model opencode:bailian/qwen4-max --suite ten
```

下面的 `run` 会产生按量调用。每个组合一次，单题限时 45 分钟。OpenCode 默认串行，支持两路作答和串行判题。默认不设金额或请求次数上限，发送给上游的请求不附加输出 Token 限制。服务端仍有自身上限。可选 `--max-requests` 限制单题请求数，`--budget-cny` 按估算费用预留单次输入和最多 12,288 个输出 Token。显式设置金额限制会压缩长推理可用空间，触顶未交付时记为无效。

```sh
python3 -B experiments/bench/cli.py run --model opencode:bailian/qwen4-max --task ledger-audit --board
```

- 可重复传入 `--model`。默认四题，指定 `--task` 时仅发所选题目。将上例的 `--task ledger-audit` 换为 `--suite ten` 可发全部十题。独立评测项目也包含全部十题和局域网榜。
- `--board` 将公开字段另存到 `.local/bench-board/`，仅合并同一正式题库的新作答。每个型号旁显示思考强度。单题也参加排名，未跑题目不计失败或验收进度。仅计每题首次有效交付，同题补测不会累计两次。按通过题数降序、通过题累计作答毫秒升序排列，同分同用时并列。用量保留在本机作答证据中，榜单只展示结果和用时。
- 三方对账沿用原榜的 `test-only-imports` 复核。仅当初判问题全部是已有规则覆盖的测试文件导入时，使用与原榜三份复核相同摘要的审查器，对全部原文件执行自测、竞态、业务和峰值验收。保留初判 `grade-original.json`、复核证据 `review-ledger.json` 和原作答用时。
- 局域网榜从空榜开始，以当前题库的清单摘要区分批次。可用 `python3 -B experiments/bench/lan_board.py --snapshot .local/十题榜.html` 导出当前合并结果。批次的 `index.html` 仅列本批，`replay` 只复验已封存的有效提交，不重新调用模型。
- 每次作答只挂载临时题包和只读工具。Docker 禁用网络，模型请求经容器内回环地址和标准输入输出由宿主转发至固定地址。禁止检索外网、MCP、其他助手、跨目录读取和任意终端命令。允许工作区读写搜索、`gofmt -w .` 和离线 `go test ./...`。部分多模块工程需由外部裁判完成全量测试。
- 每个作答目录保留 `request.json`、去敏的 `events.jsonl` 和 `attempt.json`。仅使用服务端返回的实际型号。缺报标为 unreported，改派、会话更换、计量不完整或输出截断标为 INVALID。用量以每次 API 返回为主，CLI 的 step_finish 仅用于核对，避免重复计算缓存和思考。不会把密钥、原始提示、工具正文或思考内容写入事件记录。

## 离线回归与旧协议

```sh
python3 -B experiments/bench/test_cli.py
BENCH_TEST_DOCKER=1 python3 -B experiments/bench/test_opencode.py
python3 -B experiments/bench/test_lan_board.py
```

Docker 集成用本地模拟响应驱动真实 OpenCode，故意交付未完成的实现，验证原生裁判可以判错。旧订单协议的入口保留在完整仓库的 `archive/compat/opencode.py`，独立十题包不含历史协议。
