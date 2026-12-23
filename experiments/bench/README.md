# 后端十题评测

同一条命令可以让 Codex、agy 和 OpenCode 独立作答，再用断网 Docker 验收。也可只验已有 Go 工程。无需安装 Python 或 Node 第三方包。以下命令都在项目根目录执行。

国产旗舰的型号、最高思考强度、百炼鉴权和十题实时榜入口见 [OpenCode 接入说明](OPENCODE.md)。

## 正式题库

十题使用同一套发题清单 `experiments/bench/ten_tasks.json`。短工单说明业务目标，题包中的工程文档给出接口、约束和交付要求。以发题时冻结的题包、裁判和评分规则为准。正式榜只统计这套题的新作答。旧成绩、参考实现和复验结果均不入榜。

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

三方对账与 Raft KV 会自动复核测试文件的导入。仅当初判全部问题都出现在 `internal/**/*_test.go` 的指定导入时，才进入复核。允许测试使用 Go 语法分析、文件路径、反射和正则表达式工具（含 `regexp` 与 `regexp/syntax`）。对 `os` 仅允许 `Open`、`DirFS`、`ReadFile`、`ReadDir`、`Stat`、`Lstat`、`IsNotExist`、`ErrNotExist`、`FileInfo`、`DirEntry` 和指定的性能开关读取。测试可以直接用 `os.Getenv("AUDIT_PERF")` 或 `os.LookupEnv("RUN_BENCHMARKS")` 判断是否启用可选性能测试。开关名必须是以大写字母开头的字符串字面量，只含大写英文字母、数字和下划线，按下划线分隔的最后一段须为 `PERF`、`PERFORMANCE`、`BENCH`、`BENCHMARK` 或 `BENCHMARKS`。动态名称、间接调用、读取其他环境变量、写入环境变量或启动进程不会放行。候选人是否启用自测中的可选压测，不影响正式裁判独立运行的强制验收。业务源码导入限制、保护文件和性能门槛保持不变。两题都保留全部提交，在断网 Docker 中完成自测、竞态和功能验收，对账另验峰值。初判存于 `grade-original.json`，复核记录为 `review-ledger.json` 或 `review-raft.json`。复核沿用原作答用时。

题面明确禁止修改的文件按原始字节核验。即使变化仅来自 `gofmt`，修改受保护的依赖或历史测试也会判为未通过。

拆单履约允许在根目录 `README.md` 末尾另起一行追加验收说明，原文必须逐字节保留。可追加的内容限非空 UTF-8 文本。协议、历史测试等保护文件仍按原摘要核验。追加部分的字节数和摘要记录在 `split.json` 中。

## 正式评测

需要对应客户端处于已登录状态。默认在 PATH 中寻找 `codex` 和 `agy` 或 `antigravity`。可用 `CODEX_BIN`、`AGY_BIN` 指定完整可执行文件路径。仓库里的本机工具配置也可复用。工具配置只保存程序路径。无需复制账户目录。模型名以账号实际可用列表为准。

先预览调用次数，再校验客户端登录和运行环境。下列两条命令都不调用模型作答。示例为 2 个模型、2 道题、4 次作答。可重复指定 `--task` 或 `--model`。不指定题目和套题参数时使用基础四题。

```sh
python3 -B experiments/bench/cli.py plan --task ledger-audit --task csms-ghost --model codex:gpt-6.2-astra --model agy:gemini-4-neon-medium
python3 -B experiments/bench/cli.py check --task ledger-audit --task csms-ghost --model codex:gpt-6.2-astra --model agy:gemini-4-neon-medium
```

**只有 run 会消耗模型作答额度。** 每个组合一次，限时 45 分钟。仅使用 Codex 和 agy 时默认 Medium、4 路并发。包含 OpenCode 时默认串行，可显式传入 `--jobs 9` 让最多九份作答并行。国产模型默认使用已登记的最高思考强度。更改 `--effort` 时 agy 型号后缀也要对应档位。每份代码封存后即进入串行评分队列，便于控制性能测试相互干扰。建议比较时固定硬件、并发数和机器负载。

```sh
python3 -B experiments/bench/cli.py run --task ledger-audit --task csms-ghost --model codex:gpt-6.2-astra --model agy:gemini-4-neon-medium --effort medium --jobs 4 --out .local/trial
```

每次作答只发起始包。使用一次性工作区和独立客户端历史，继承登录授权，禁用记忆、外部检索和其他助手。限制仅作用于评测进程。未回报实际型号的提交会明确标记为按请求型号列示。已公开的测试用例可以复现，无法证明服务端从未接触过相似代码。严格盲测请另行保存未公开的用例。

豆包 Seed 2.1 Pro 在方舟明确返回长度截断时可[自动续写](OPENCODE.md#豆包截断续写)，每题至多 2 次。继续使用本次会话、代码和原计时，额外请求计入同一份作答的用量与预算。用完续写次数仍被截断时，验证通过且有修改的工程会作为本地草稿保留，不自动评分。历史未交卷的作答不会因此自动重跑。

## 交付和判分边界

- 拆单履约、在线迁移、遗留对账沿用各自的业务原始分和起始基线。归一化后，缺少新增且实际通过的回归测试、缺少非空交付说明各扣 5 分，最低 0 分。缺一项即不算完整通过。最终扣分见 `deliveryPenalty`，证据见 `grade.json` 的 `diagnostics.delivery`。
- 测试须在新建的 `*_test.go` 中声明，测试函数必须有非空函数体，且在提交工程内的同包 Go 测试事件中实际通过。已有测试、跳过的测试及隐藏测试不能替代。此检查只能验证执行，不能衡量断言的充分性。
- 拆单和迁移可以新建 Markdown 交付说明。拆单也可追加根目录 README，迁移还允许在既有 docs 下的 Markdown 末尾追加。遗留对账须提交根目录 `DIAGNOSIS.md`，不得新增其他语言或二进制构建文件。各题具体路径以起始包 README 为准。
- 外卖、优惠券向离线构建器传递完整的受检工程，包含嵌入资源。服务业务前置检查失败时记录失败阶段及原因，继续验收其他独立阶段。驱动异常、失去容器或证据不完整仍需复核。
- 两道服务题在写入结束后单独验证热点库存读取。200 次返回必须全部正确，窗口内 Redis 有效读命令和键命中次数增量须分别达到 100。该指标不统计纯写入，也无法直接证明每条 Redis 命令与具体请求的因果关系。

## 如何读结果

全部十道题统一采用 **每题满分 100 分（十题总分 1000 分）的基线归一化打分制**（评分公式与基线定义在 `experiments/bench/scoring.py`）。合规检查不通过（改受保护文件/依赖、AST 违规）或任意模块/业务包离线编译失败直接计 **0 分**；原始分再按各题零改动起始工程基线归一化为最终能力分 `max(0, (raw - baseline) / (100 - baseline) * 100)`，确保**零改动交白卷严格计 0 分、全项达标计 100 分**（原始分与基线分同步保留在 `grade.json` 中供分析）。

| 题号 | 考察内容 | 原始分拆解（满分 100，基线归一化为 0–100 正式分） |
|---|---|---|
| `ledger-audit` | 三方账本、退款尾差和异步延迟 | 零误报与并发底线 15 + 57 组业务异常按比例 60 + 8 万单峰值正确 10 + 峰值性能第 4 档 15（基线 0） |
| `csms-ghost` | 约 2.4 万行充电平台的会话串单、慢推送和实时上报 | 既有 14 套回归与自测竞态 10 + 三项幽灵故障各 30（基线 10） |
| `lsm-quant` | 磁盘 KV、持久化、区间聚合和内存预算 | 自测与 L0 正确性三项共 30 + 28 MiB 堆红线第 1 档 25 + 性能 2/3/4 档各 15（基线 10） |
| `raft-kv` | 选主、日志、快照和故障下的一致性 | 自测竞态 10 + L1 选主 20 + L2 分区持久 25 + L3 快照 20 + L4 线性一致 25（基线 10） |
| `csms-parking` | 充电占桩、费率变更、账单和红冲 | 既有回归与自测竞态 16 + 6 项独立黑盒业务各 14（基线 16） |
| `coupon-chaos` | 优惠券分摊、退货与并发履约 | 基础 35 + 故障 35 + 压测正确性 3 + 延迟缓存性能 7 + 文档竞态自测 20（固定分母，基线 0） |
| `takeout` | 外卖交易与双实例履约 | 基础 25 + 迟到超时 20 + 接管 25 + 压测正确性 5 + 延迟缓存性能 10 + 文档竞态自测 15（固定分母，基线 0） |
| `split` | 分批发货、取消与新旧混部 | 3 模块离线自测各 5（共 15）+ 33 组契约与混部场景按比例 85（基线 15） |
| `move` | 聊天记录在线迁移和切回 | 4 模块回归自测 15 + 旧版兼容 25 + 三档消息规模迁移各 20（基线 40） |
| `B` | 遗留系统对账与交班结算 | 原业务回归 16 + 12 项隐藏协议回放与对账用例各 7（基线 72） |

`index.html` 默认显示一张榜单，可按客户端或型号筛选，筛选后保留全榜名次。有一份有效判定就显示暂列名次。**先按总分降序排列，总分相同时按得分题（>0 分）的累计开发毫秒升序排列**，两项都相同则并列。实时联合榜同时校验 `bankSha256` 与 `scoringSha256`，防止不同题库或评分权重版本混榜。每题独立计时，每题一次，排队、验收、0 分和无效项均不计时。运行中页面每 3 秒刷新。无效项单列，比较成绩时请同时查看有效交付数。点击任意非满分题格可查看各维度得分拆解与未通过检查项。

- 外卖和优惠券至少通过一项业务检查才计文档和自测分，单个阶段仅有日志检查通过时该阶段不给分。自测须包含新增的非空测试，且在所属包实际执行通过。业务响应格式不合要求按该项失败处理。能确认来自候选自测的超时和内存耗尽只影响自测，无法归因的环境中断须复核。
- AC 沿用各题公布的验收门槛。三方对账要求业务和峰值结果正确，磁盘 KV 要求正确性与内存限制达标。这两题的性能进阶项影响分数。跨题比较请看总分和满分题数。原生 grade.py 用于单阶段诊断，正式成绩统一通过本目录的 CLI 生成，包含自测导入复核。

离线复验使用原始 `attempt.json` 中的开发时长。校准和单份本地验收没有模型计时。同分组缺少计时时保留并列。

- `plan.json` 记录题包、裁判、发题程序摘要和运行配置。`scores.json` 保存榜单及逐题结果。
- 每个 `job-*` 目录在成功封存后保留交付副本与文件摘要，完成验收后另有 `grade.json`。正式作答另有请求、尝试和去敏事件记录。对外分享前检查交付内容及诊断日志。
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

一次操作被拒后，作答者可以在同一会话里改正并继续。不重启作答，不重置计时，不再额外发题。正常交卷的代码照常进入验收。

- agy 会话使用临时配置目录内的 [PreToolUse 钩子](https://antigravity.google/docs/hooks/?tab=cli)。在执行前检查工具、工作路径和命令，向模型返回拒绝原因。每批先复制并校验一份 agy 可执行文件。版本检查、登录和作答共用这份副本，子进程[关闭 agy 自动更新](https://antigravity.google/docs/cli/troubleshooting/)。同一批排队的任务也使用该版本，批次结束后清理副本。Mac 上的安装和设置保持原样。
- Codex 使用原生文件系统和网络沙箱。收到工具开始事件时等待客户端返回结果，已确认的权限拒绝可以恢复。保持禁用用户自定义钩子，禁止加载历史记录。
- `shell-positions-v3` 检查直接调用、常用包装命令、重定向和目录切换。它与客户端沙箱共同工作，不能独立覆盖任意程序的内部行为。agy 可以使用本次会话的 scratch 目录，通过只读工具查看同一会话的任务日志和步骤输出。
- 如果隔离设置失效、实际执行了禁止的操作或缺少必要的拒绝证据，仍会阻止该次交付计分。原有 45 分钟限时不变。
- agy 有时把长命令的事件摘要截为前 512 个字符加省略号。评测器仍按完整命令拦截，先按原文摘要核对，再用同一会话、同一规则下的拒绝记录核对失败事件的截短摘要。一条记录最多使用一次。命令成功、缺少证据或截短摘要对应多条不同命令时，不能凭截短摘要通过检查。

Codex 和 agy 正常交卷且通过模型、会话和隔离检查后，评测器先保存代码，再检查客户端文件。机器上安装的 agy 更新时，已固定的副本仍可正常验收计分。若本次实际使用的可执行文件被替换或移除，`attempt.json` 会记录 `clientBinary`、原用时、`sealed` 和 `usable`。若 `sealed=true` 且 `usable=false`，可核对 `files.json` 后用 `grade` 独立验收原稿，例如 `python3 -B experiments/bench/cli.py grade csms-ghost 批次目录/job-01/submission`。这项本地验收不请求模型，也不自动写入正式榜。

项目的 `.local/blocked-commands/` 只供本机排查。`<run>.json` 记录首次命中的工具、规则和原始参数，`<run>.denied.jsonl` 保存执行前拒绝的规则和摘要。运行编号来自 `request.json`。目录权限为 `0700`，文件权限为 `0600`。禁止把这些记录放入榜单、交付包或对外日志。记录写入失败不会放行被拒操作。

已结案的旧运行只保留当时实际采集的摘要。不得凭摘要推断发生过联网、查阅历史或作弊。安装新版本前请让使用旧版文件摘要的评测与最终复验自然结束。
