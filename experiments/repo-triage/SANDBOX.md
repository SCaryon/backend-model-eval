# 评测专用环境与登录复用

本地评测使用 [一次性环境](../../v191/runner/isolation.mjs)。发题人正常登录后，评测复用登录状态。登录过期、无法确认新会话或沙箱配置无效时，停止启动或将对应交付标为不可用。不要为解决登录问题把个人配置、历史或凭据放入题包。

## 两种客户端

| 入口 | 登录 | 每次重新创建的内容 |
|---|---|---|
| agy | macOS 由原 HOME 查找原生登录。单次启动用 `--gemini_dir`、`--app_data_dir` 指向私有临时目录 | 独立应用数据、新项目、新会话、日志、Go 缓存和临时目录 |
| Codex | 从当前 CODEX_HOME 或默认 ~/.codex 读取已登录的 auth.json，仅复制此文件，权限 0600。可由 BENCH_CODEX_AUTH_FILE 指定受保护的本地认证文件 | 私有 HOME 和 CODEX_HOME、独立工作区、缓存和临时会话 |

agy 发题前检查登录和空会话列表，启用终端沙箱、新项目和内嵌服务，禁用斜杠命令展开。权限参数只影响本次会话，限制个人目录、客户端私有目录、网址和 MCP 访问。只读评审使用独立副本，额外禁用命令和写入。收件检查新项目标识、沙箱启动记录与无效权限告警。agy 保留原 HOME 用于登录，不能据此声称整个系统用户或服务端状态已经隔离。

Codex 使用 `--no-daemon`、`--ephemeral`、`--ignore-user-config`，禁用记忆、插件、联网搜索和多代理。单次权限配置允许写项目和独立构建目录，禁止命令联网，拒绝命令读取临时 CODEX_HOME。客户端可以使用认证副本，结束后清除，不把变更同步回主机。认证副本和原件均按密码保护，不进入工作区、仓库或审计包。

两边都显式声明禁止使用记忆、旧答案、外部搜索和其他助手。发现违规工具、越界路径或无效规则时需要复核。脚本不能证明厂商服务端绝对无历史上下文。若本机登录失效，先在日常客户端续登，再用下方检查确认可用。

## 运行和审计

- 实验入口通过 `startSandboxAnswer` 只接收 `scope: 'assessment-sandbox'`。R2、遗留工程、外卖、优惠券和充电平台共用同一发题函数。拆单、v191 的 agy 和 Codex 发题入口，以及遗留工程只读复核，也使用同一个环境模块。更早的历史脚本不作为新发题入口。
- 收件后保留交付副本和审计摘要。调度器在 finally 中调用 dispose，启动异常、正常退出及收到 SIGINT 或 SIGTERM 时也清理。强制终止整个调度器或断电可能留下临时目录。不要把临时目录纳入交付。
- 新发题前重新冻结启动器和策略。历史校验使用 [原启动器快照](../frozen-launchers.zip) 中的文本逐一核对原始摘要，不使用历史入口发题。
- 离线测试使用 `node --test v191/test/*.test.mjs experiments/repo-triage/sandbox.test.mjs experiments/legacy-pair/sandbox.test.mjs`。
- 本机登录与隔离验证使用 `node v191/test/profile-probe.mjs`。需要本机配置的两个 CLI 和 Go。agy 启动两次空输入会话，分别检查答题和评审模式。Codex 两次检查登录、沙箱内的本地编译及外部文件拒读。不会发送题目，不打印凭据。

参考 [Google 登录](https://antigravity.google/docs/install/?tab=cli)、[Google 权限](https://antigravity.google/docs/permissions/?tab=cli)、[Codex 登录](https://developers.openai.com/codex/auth/) 和 [Codex 权限配置](https://developers.openai.com/codex/permissions/)。CLI 参数及输出可能随版本变化，升级后复跑本机验证。
