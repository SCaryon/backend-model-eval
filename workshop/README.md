# v1.6.0 · 复核三张工单

本版用合成的展览管理系统进行真实开发和验收。规则见[冻结协议](protocol.md)，读数见[结果报告](../reports/workshop-160/README.md)。每题独立选择是否扩量，选题依据见[决定文件](../runs/workshop-160/decision.json)。换机续传有一份测试发现参考实现的遗漏，详见[保留原判的补充复核](recheck/README.md)。

## 先选要核对的内容

| 目标 | 需要什么 | 命令 |
| --- | --- | --- |
| 核对文件、计划、样本、分母、扩量依据和报表 | 源码仓库或完整 ZIP | `bash workshop/local.sh check` |
| 查阅已登记的开发次数与扩量范围 | 两者均可 | `bash workshop/local.sh status` |
| 逐份重新判定开发与校准归档 | [完整 ZIP](https://github.com/SCaryon/backend-model-eval/releases/download/v1.6.0/backend-model-eval-v1.6.0.zip) | `bash workshop/local.sh full` |
| 查某一次提交的三轮结果、测试与断言 | 两者均可 | `bash workshop/local.sh inspect astra63-low-migrate-1` |
| 查问题现场的输入、原工程和独立修复响应 | 两者均可 | `bash workshop/local.sh inspect example receipt` |
| 查补充检查首次失败时的输入、预期、实际返回及复现情况 | 两者均可 | `bash workshop/local.sh inspect follow-neon-low-migrate-1 samples` |
| 查看选题依据和各档重复偏差 | 两者均可 | `bash workshop/local.sh inspect gates` |
| 核对同一套测试在修正后参考副本上的结果 | 两者均可 | `bash workshop/local.sh inspect follow-neon-high-migrate-3` |
| 查子进程复核的父子触发数及移植结果 | 两者均可 | `bash workshop/local.sh inspect relay-astra62-high-restore-1` |

在解压后的项目根目录使用 Bash 和 Node.js。开发环境使用 Node.js 23，离线入口仅用内置模块。上述命令不调用模型、Docker、Go 或外部服务，不会重新开发或重新执行候选代码。完整复算读取归档的 stdout、stderr、运行元数据和构建记录，使用冻结的判定程序再次计算。它不能证明每次重新运行都产生同样的并发调度。

**下载时选择发布页的 backend-model-eval-v1.6.0.zip。** GitHub 自动生成的 Source code 只有源码与精简结果，没有完整原始输出、PDF 和交互报告。完整 ZIP 内的 `reports/workshop-160/index.html` 也可直接离线打开。下载文件可用同一发布页的 SHA256SUMS.txt 核对。仓库包含过往版本的精简报告，历史版本 full 需要各自的完整 ZIP。

## 看一份原始响应

```bash
bash workshop/local.sh inspect example migrate
bash workshop/local.sh inspect ref-migrate-starter scope-003 1
bash workshop/local.sh inspect ref-migrate-clean scope-003 1
bash workshop/local.sh inspect example restore
bash workshop/local.sh inspect example receipt
bash workshop/local.sh inspect astra63-low-migrate-1 files
bash workshop/local.sh inspect astra63-low-migrate-1 samples
bash workshop/local.sh inspect astra62-xhigh-restore-1 control 1
bash workshop/local.sh inspect relay-astra62-xhigh-restore-1 retain 1
```

编号来自 [trials.csv](../reports/workshop-160/trials.csv)。`files` 列出源文件和原始证据摘要。`samples` 选普通第一轮中每组首个可观测偏差，排除因前一步无法恢复而受阻的记录。若第一轮通过，该列表可以为空。检查点后面的数字是验收轮次，从 1 到 3，不能当作开发序号。

```bash
bash workshop/local.sh inspect astra63-low-migrate-1 scope-003 2
bash workshop/local.sh inspect astra63-low-migrate-1 control 1
bash workshop/local.sh inspect astra63-low-migrate-1 scope 1
bash workshop/local.sh inspect astra63-low-migrate-1 race
```

完整 ZIP 可按以上方式读某个检查点的原始响应、正常对照、单项回退或竞态记录。如果该提交没有通过构建，请先查 `files` 获取实际存在的记录名。查看单项回退也可在 [tests.csv](../reports/workshop-160/tests.csv) 找到判定、触发次数、测试名和源码行。所有提交的源码按原始字节保存，文件名附加 `.txt`。

## 查实现和证据

- [三份起始工程](tasks)来自同一个项目。每次开发只拿到自己的目录、工单、文档、现场记录和七项原有测试。与模型分开的[参考修复](answer)、[独立预期和校准](business)及[手写测试](fixtures)均在请求前固定。
- [子进程复核](relay/README.md)记录测试移植工具如何占用了候选测试的交接数据。该次复核固定使用中断恢复的全部 57 份原提交，独立列出，不更改原判。
- [开发与批次程序](pilot)和[运行记录](runtime)分别保留源文件摘要、精简事件和外部观察。开发过程中不保存完整会话或工具命令。模型开发一次，正常验收三轮，另运行竞态版和测试移植。一次独立开发只能产生一份结果。
- [冻结输入](../runs/workshop-160/inputs.json)记录模型、客户端、参数、时间上限、题面和验收程序的摘要。清单列出所有候选位置，是否实际启动由 [pilot.json](../runs/workshop-160/pilot.json) 和 [expansion.json](../runs/workshop-160/expansion.json) 记录。空的扩量文件表示没有符合要求的工单。
- [结果读取器](results.mjs)核对每个位置、提交和判定的内部约束。[第二套读取程序](audit.mjs)另查容器唯一性、重开、现场字段、触发标记和断言行。[交互报告](report)与 CSV 均从同一组结果生成。check 仅在装有完整原始目录时扫描原始摘要，full 要求目录完整并复判。
- [发布清单](../reports/workshop-160/sha256.txt)覆盖本版源码和精简数据，排除清单自身。[附件摘要](../reports/workshop-160/artifacts.sha256)列出 PDF 和 HTML。[原始记录摘要](../runs/workshop-160/evidence.sha256)的相对路径以 `runs/workshop-160/evidence/` 为基准。清单可以发现意外改动，需要与可信发布点配合使用。
- v1.5 的项目首页和两份旧版读取程序保存在 `history/v1.5.0-sources.json.gz`。旧版校验依据原始发布清单与存档内容，新版清单覆盖现行文件和这份存档。

模型开发和容器执行属于维护阶段，依赖本机工具、额度、固定镜像和独立工作区。复核报告只需使用以上离线入口。计时受到同机并发影响，回归移植是指定行为的检出实验，无法据此推断真实线上故障率。
