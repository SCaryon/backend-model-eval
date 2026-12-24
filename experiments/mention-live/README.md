# 未读提醒 · 真实仓库试题

本目录用于维护和复验。模型只收到固定版本的 Mattermost 后端工程、原有测试和 [TASK.md](TASK.md)。评测用的登录隔离、禁止记忆和外部搜索声明由客户端统一添加。本说明、参考对照和验收程序都在发题包外。

## 来源与准备

- 上游为 [Mattermost dee298c](https://github.com/mattermost/mattermost/tree/dee298cebdb043ac3398c7e025ff7805715684c8/server)。源码压缩包摘要在 [prepare.py](prepare.py)。保留后端的两个模块、原有文档、测试与许可证。去除上游给自动助手的 AGENTS.md，加入用于同时构建两个模块的 Go 工作区文件。原始工作树和工单各有独立摘要。
- 本机校准支持 macOS（arm64/amd64）与 Linux（arm64/amd64），目标服务容器自动匹配固定 Go 镜像架构，Go 1.27.5，PostgreSQL 16。每次发题复制独立的离线工具和模块目录，允许在仓库中自行修改、新增、移动或删除代码。评测不要求触及特定目录、编写特定数量测试或使用某种修复方式。
- **跨机复验支持范围**：跨机 `replay` 与跨机并榜支持**相同目标容器架构**下的不同宿主机（例如 `macOS arm64` ↔ `Linux arm64` 可共享 `runtime-spec.json`、`old` 与 `bankSha256` 直接复验；`arm64` 与 `amd64` 属于不同目标架构规格，不跨架构混榜）。易变的本地 `builder.id` 和宿主机 `toolkit.sha256` 留在 `runtime.localFiles` 中，由 `preflight` 校验实际构建镜像内的 Go 版本、目标架构、离线依赖与 `runtime-spec.json` 一致，避免把环境错配误算成提交编译失败。
- 初次准备时，将上游固定提交的源码归档放在项目根目录下的 `.local/unread-pilot/source.tgz`，也可用 `--source` 指定。可用 `--target-arch arm64|amd64` 显式校验并锁定目标容器架构。准备程序在安装前核对归档摘要。工具和依赖按 Go 校验机制下载。预先准备好框架锁定的两个 Docker 镜像。缓存目录必须为空，已有缓存直接复用。重新构建缓存后，重新核验并评审当前输入。

```sh
python3 -B experiments/mention-live/prepare.py
python3 -B experiments/mention-live/runtime.py --cache .local/mattermost-runtime --target-arch arm64
```

## 验收口径

在断网构建容器中编译交付的 Mattermost 服务入口及全部生产模块包（`./...`、`./public/...`），并编译所有受改动/删除影响的包（仍保留 Go 文件的包）的既有测试文件（`go test -c -o /dev/null`），保存本次服务程序的摘要。全模块或受影响包测试编译失败计 0 分。每次新版服务就绪后，各客户端共享工单写明的两分钟历史误报恢复窗口。检查活跃收件人首次完整结果的实际到达时间。另一收件人在观察期内不刷新，等满两分钟才读一次，再复核是否稳定。混跑时由旧版删除的消息要在接手版本中不可见，残留计数在下次升级后统一核对。普通操作仅等待可见数据收敛，HTTP 失败不被重试掩盖。每一组均从独立 PostgreSQL 和原版服务开始，创建临时测试账号和两个独立登录会话。对提交版仅调用服务公开 API。校验未读数、点名、条件刷新、团队与全局频道列表、单个成员的详情、讨论串列表和详情（含升级前历史部分删回复保留有效提醒）、团队汇总，以及实际保留消息的身份与内容。发布期间经旧端读取会话，另验两版同时在线时交叉收发、逐条核对已投递私信、回退到旧版时写入、重新启用新版和重启之后的结果。新增 `scale` 组在 4,096 条历史未读下核验升级恢复与连续 12 轮刷新的未读/提醒结果正确性，同时将稳态刷新期间 `posts` 表的读取行数记入 `diagnostics.business.scale.postsReads` 作为诊断指标（因工单未公开扫描行上限，当前不因扫描行数单独扣分；若后续纳入性能计分，须先在工单公开用户可感知性能要求并重新校准冻结）。

这是服务端刷新行为的实测。没有启动实体手机、操作系统通知或真实推送平台。切换期间检验持续服务的样本，未证明任意生产流量下的可用性。公共 API 的可见结果决定各组通过与否。十组等权，基线为未修原版的 0/10。按通过组数折算为 0 到 100 的整数分，十组全过才是 AC。改动范围和代码行数不另计分。

## 校准和独立试跑

运行下列命令之前，先选择一个未使用的输出目录。解压的题包是唯一交付输入。参考脚本仅产生离线校准用的受控实现，不是生产修复建议。除正确对照（`correct`，应通过全部 10 组并在诊断中记录 `postsReads`）外，可用 `zero`、`channel-only`、`stale-detail`、`no-dm` 和 `root-count` 检查错误方案。离线验收不发题、不写榜。

```sh
python3 -B experiments/mention-live/test_observations.py
python3 -B experiments/mention-live/reference/controls.py 原题解压目录 正确对照目录 correct
python3 -B experiments/bench/cli.py grade mention-live 正确对照目录 --out 验收目录
python3 -B experiments/bench/cli.py replay 验收目录 --out 复验目录
```

按[新题评审流程](../../docs/task-review.md)核验至少三轮完整记录。在 Codex 或 agy 上独立试跑只接受显式的 `--trial --task mention-live`。未完成复审时允许预览和环境检查，发题会被拦下。实际运行将下例的 `plan` 换成 `run`，每个模型一次。试跑与七题正式榜分开。重放原交付用 `replay`，不再向作答客户端发送请求。

```sh
python3 -B experiments/bench/cli.py plan --trial --task mention-live --model codex:gpt-6.3-astra --model agy:gemini-4-neon-medium --effort medium --jobs 2 --board
python3 -B experiments/bench/cli.py check --trial --task mention-live --model codex:gpt-6.3-astra --model agy:gemini-4-neon-medium --effort medium
```

## 实时和离线榜单

带 `--board` 的批次在自己的输出目录生成 `trial-board/`。将下例的目录换成本批目录。可使用现有的密码入口及本机已安装的 cloudflared。每个试跑榜独立管理地址和会话，启动、状态和关闭均须传同一目录。请勿把运行凭证或整份交付当作静态网页发布。

```sh
BENCH_TRIAL_BOARD="批次目录/trial-board" python3 -B experiments/bench/lan_board.py --snapshot output/未读提醒榜单.html
BENCH_TRIAL_BOARD="批次目录/trial-board" python3 -B experiments/bench/remote_board.py status --password
```
