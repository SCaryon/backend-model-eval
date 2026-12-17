# v1.5.0 复算指南

[阅读评测结果](../reports/lab-150/README.md) · [离线交互版](https://github.com/SCaryon/backend-model-eval/releases/download/v1.5.0/dashboard-v1.5.0.html) · [发布页与完整包](https://github.com/SCaryon/backend-model-eval/releases/tag/v1.5.0)

本轮问两个问题。旧题的 24 份已交付代码能否撑到合同规定的边界？当工单需要跨模块排障，同一系列的 Low 和 High 在交付、开发用时与后续回归测试上分别差多少？

| 实验 | 范围 | 检查依据 | 结果 |
| --- | --- | --- | --- |
| 旧题复测 | v1.4.0 的两道题、24 份原提交，无新开发 | [追加场景](extension.md) | [逐份复测](../reports/lab-150/extension.csv) |
| 新工单 | [离线交付台](desk/TASK.md)，四档各开发三次 | [预先固定的协议](protocol.md) | [首次判定](../runs/lab-150/pilot.json) |
| 参考纠错 | 再移植同样的 12 份测试，重新检查原六种回退 | [纠错说明](extra/README.md) | [纠错前后并列](../reports/lab-150/regressions.csv) |
| 事后探索 | 同一批提交，追加两类格式错误和十二种相邻行为 | [追加计划](../runs/lab-150/followup-plan.json) | [格式检查](../reports/lab-150/cursors.csv) · [测试检出](../reports/lab-150/neighbors.csv) |

新旧任务用本地合成业务数据。开发和验收均为实际运行。每档仅有一张新工单的三次独立提交。首次验收和追加诊断分开保留，禁止将追加项算入主交付或借此改动旧版分数。开发工具、共享资源和任务的选择都会影响观察值。

## 最快看懂一个故障

只看结果可以直接打开下载的 HTML。点开一份提交，在“六项复核”和“追加诊断”中点断言位置，可以查看对应的测试和代码差异。要自己复算，在解压后的项目根目录执行下方命令。只需 Bash 和 Node.js 内置模块，实测 Node.js 23.11.0。检查过程无需联网、安装依赖、运行候选程序或调用模型。

```sh
bash lab/local.sh check
bash lab/local.sh inspect example page
bash lab/local.sh inspect astra63-low-desk-2
bash lab/local.sh inspect x-neon-low-folio-1
```

- `check` 校验文件摘要、已封存的 24 份原提交与 12 份新提交、对照、先后顺序和观测值，运行单元测试，在内存重建 Markdown、9 张 CSV 及单文件 HTML。比对已有成品字节。PDF 只校验文件摘要。
- `example page` 展示起始工程的实际响应与独立期望。前三张已经交付后，应发 4、5、6 号作品，原工程提前换版。另可选 `batch`、`history`、`delta`、`bridge` 和 `terminal`。
- `inspect` 后面接提交编号可看单份判定，接 `files` 可列原始记录。前缀 `x-` 为旧题复测，`y-` 为纠错与探索。无前缀的新工单编号保留第一次移植的结果。

## 用原始响应重新判定

在[发布页](https://github.com/SCaryon/backend-model-eval/releases/tag/v1.5.0)选择 `backend-model-eval-v1.5.0.zip`，解压到空目录。GitHub 自动生成的源代码包只含轻量记录。完整包另含离线 HTML、印刷版及本轮全部 1,390 份压缩记录。若下载了全部附件，可先在下载目录执行 `shasum -a 256 -c SHA256SUMS.txt`。

```sh
bash lab/local.sh full
bash lab/local.sh inspect astra63-low-desk-2 probe-control-1
bash lab/local.sh inspect y-astra63-low-desk-2 probe-control-1
bash lab/local.sh inspect y-astra63-low-desk-1 modern-004 1
bash lab/local.sh inspect y-astra63-low-desk-2 preview 1
```

1. [文件清单](../reports/lab-150/sha256.txt)覆盖版本文件和[成品摘要](../reports/lab-150/artifacts.sha256)。[原始记录清单](../runs/lab-150/evidence.sha256)的路径相对 `runs/lab-150/evidence/`。校验清单用于发现文件缺失或变动，核对版本时请一并检查 Git 标签和发布页摘要。
2. [主复算程序](results.mjs)读取 71 份构建记录和 1,319 次容器运行的日志，重新生成场景、比较实际与预期、检查三次断言及触发计数，核对首次判定和补充结果。[第二套统计](crosscheck.mjs)从原始输出单独读取指定断言、格式检查、检出数及普通观测量，再与报告对照。离线重判沿用已记录的运行与调度结果。
3. 上面两个 `probe-control-1` 可以对照参考实现纠错前后的日志。`modern-004` 查看缺少起点字段的续页请求，`preview` 查看未收齐就提前显示的回退。三次独立复测以末尾的 1、2、3 选择。只有完整包包含每次运行的标准输出。

## 可追溯范围

- [原始试跑索引](../runs/lab-150/primary-index.json)及[首次清单](../runs/lab-150/primary.sha256)在追加实验前固定。[全量索引](../runs/lab-150/index.json)另列追加摘要。每份代码、测试和客户端事件摘要保存在[提交目录](../runs/lab-150/submissions)。源码加 `.txt` 后缀，内容与实际交卷一致。
- [项目合同](desk/docs/exchange.md)要求旧记录使用字符串数组，新记录显式给出起点。Astra Low 的[第 2 份测试](../runs/lab-150/submissions/astra63-low-desk-2/files/handoff_test.go.txt#L197)指出了独立参考的两处遗漏。修订只在参考副本进行。6 项原先无法判定的结果仍可查看。
- [历史副本](../history/v1.4.0-sources.json.gz)仅保留 v1.4.0 的根目录说明和旧版校验脚本原文。`bash repair/local.sh check` 仍按上一版原始清单核对历史结果。旧版完整复算所需的大体积记录保留在[原发布页](https://github.com/SCaryon/backend-model-eval/releases/tag/v1.4.0)。
- [开发配置](../runs/lab-150/inputs.json)与[提交表](../reports/lab-150/attempts.csv)分别列出请求型号和可用的客户端回传。6 次 Codex 开发仅能按请求型号记录。6 次 Gemini 开发有回传型号。两个工具各自报告的输出量仅做同系列比较。
