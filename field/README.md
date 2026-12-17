# v1.3.0 本机复核指南

[结果与逐次提交](../reports/field-130/README.md) · [试验协议](protocol.md) · [下载交互版](https://github.com/SCaryon/backend-model-eval/releases/download/v1.3.0/dashboard-v1.3.0.html) · [私有仓库发布页](https://github.com/SCaryon/backend-model-eval/releases/tag/v1.3.0)

**归档说明**　以下完整复算和逐条查看命令针对 v1.3.0 完整包。在当前主分支，`bash field/local.sh check` 仅校验仍随仓库提供的历史文件和对照，`bash field/local.sh full` 要求全部历史原始记录到齐。要复算历史结果，请单独解压该版本的完整 ZIP，在其根目录运行 `bash field/local.sh check`。主分支保存了九份后续改动过的历史文件原文，完整复算只运行与旧版清单吻合的冻结副本。

为了保留当时的评分条件，开发输入、工具配置和验收记录与交付样本一并冻结。查看时可下载发布附件中的 HTML，直接在浏览器里打开。表格、筛选、健康消息曲线、对照示例和变更代码都嵌在文件里。只有跳到仓库链接时才需要网络和权限。PDF 保留主要统计、局部故障对照与判定条件。

在“两档对照”里可任选两份通知交付和复测轮次。选择“健康商户合计”查看从场景开始到送达的进度。切换到单家故障商户时，时间轴零点设在这家恢复的时刻。拖动滑块查看剩余消息数、已发生的调用与最终清空耗时。双商户场景中的 m4、m9 分别在 1,150 和 1,600 毫秒恢复。

## 只复核结果

在完整 ZIP 或对应版本仓库的根目录使用 Bash 和 Node.js，验证时实测 Node 23.11.0。此流程不发模型请求，不运行 Docker，不执行模型提交的代码，也不需要安装依赖。

```sh
bash field/local.sh check
```

流程先校验 `reports/field-130/sha256.txt`，再复算九份对照、试跑准入、114 次开发、全部观测及不计分的测试变更实验。从原始记录重建 Markdown、七份 CSV、汇总 JSON、带打印样式的交互 HTML，逐文件比对摘要。PDF 作为静态成品核对 SHA-256。发布 ZIP 本身的 SHA-256 另见发布附件。若从 Git 克隆，请保持原始换行和大小写，不要先格式化题面或解压原地覆盖 .gz 文件。

若只想独立复算本轮全通过的结论，可用 `node field/report/crosscheck.mjs`。它重新读取所有通知负载的原始回调，以独立的去重、排队和计时逻辑复核送达情况，将作品查询结果与参考实现实际响应逐项比较。完整检查也会自动执行这一步。

单条检查以 `attempts.csv` 的“会话”列为准。下列示例读取第 1 次 Low 档作品题，以及同一档位通知题的功能、负载原始记录。`trace` 第一参数为 0 时表示功能组，1 到 5 表示复测轮次；第二参数为组内从 1 开始的场景号。负载场景 1 至 3 分别是正常突发、单家热点、双家故障叠加限流。

```sh
bash field/local.sh inspect astra63-low-works-1
bash field/local.sh inspect astra63-low-works-1 request W001
bash field/local.sh inspect astra63-low-works-1 request W115
bash field/local.sh inspect astra63-low-relay-1 tests
bash field/local.sh inspect astra63-low-relay-1 trace 0 4
bash field/local.sh inspect astra63-low-relay-1 trace 1 3
bash field/local.sh inspect astra63-low-relay-1 layers
```

单次响应中 `nextPage` 表示是否应有后续页，新游标由被测实现生成，评分按后续请求行为验证。通知的 Start、End、Return 等原始观测以场景开始时刻为零点，单位为微秒，Retry 为毫秒。时间线上的场景级成功以实际完成终态计算。可以从 `tests` 区分静态检查、编译和测试结果。

## 复核新增测试的三次结果

单独复算本次补充实验使用 `node field/check-diagnostic.mjs`，也已包含在 `bash field/local.sh check` 中。**保留了一处原脚本勘误。** 冻结的 `diagnostic-1` 完成 1,740 次执行并写出汇总后，末尾的内存对象比较失败。成功构建时的 `reason: undefined` 在 JSON 中被省略，涉及两份对照和 114 份提交。原脚本的 `check` 子命令也会遇到同一问题。冻结程序和输出均保留，复核请用上面的新入口。

新入口调用同一个 `verifyAll(false)` 逐次重建原始结论，只在严格对象比较中去除值为 undefined 的顶层行属性 `reason`，并要求重新序列化的汇总与原文件**每个字节都一致**。发现有值的原因缺失、次数变化、其他字段缺失或字节不同均会失败。汇总文件 SHA-256 为 `7148359fc98f4d0aff09b9ad7630a4ddfa3dfe9ad4658478718615022fa987c9`。

以下示例取 Gemini 4 Neon Low 的第二份通知提交。三次均出现提前重试，前两次测试通过，第三次触发断言。协议将它列为待复核。在该项实验中，测试失败可能表明它成功发现了有意引入的回归。

```sh
bash field/local.sh inspect neon-low-relay-2 diagnostic
bash field/local.sh inspect neon-low-relay-2 diagnostic control
bash field/local.sh inspect neon-low-relay-2 diagnostic retry
bash field/local.sh inspect neon-low-relay-2 diagnostic retry 3
```

`diagnostic` 展示四种变更的判定。追加变更名会列出三次独立执行的观测，进一步指定序号会显示该次完整测试输出。可用的变更名见 `diagnostic` 返回值中的 `variant`，正常对照统一为 `control`。这些记录保留在副本中，不回写原始验收。

### 两个可以直接对照的案例

以下两组各有一个模型提交和一个独立手写对照。两者使用各自的实现与测试。能否检出相同的变更可以对照，不能视作向模型的原始提交补上测试后再评分。

```sh
bash field/local.sh inspect astra62-high-works-2 diagnostic union
bash field/local.sh inspect ref-works diagnostic union
bash field/local.sh inspect astra62-low-relay-1 diagnostic collision
bash field/local.sh inspect ref-relay diagnostic collision
```

- [作品测试对照](diagnostic/works_fixture_test.go.txt#L30)以作者本人身份查询，四条记录分别为视频、照片、视频和文字。一次请求同时选中视频与照片，正常应有三条，只返回第一类会变成两条。进一步检查时可把三条 ID 和顺序也一并核对。
- [通知测试对照](diagnostic/relay_fixture_test.go.txt#L30)给 A 和 B 分别发送同号消息。即使总成功数不变，实际回调次数从二变一也会失败。真实业务中还可以逐个比较商户和消息 ID，避免重复与遗漏相互抵消。

## 还原一次交付

```sh
bash field/local.sh inspect astra63-low-works-1 extract sample-works
```

这条命令只在新的 `.local/sample-works/` 目录写入题包与该次封存的文件。目录如已存在会停止。提交的代码、注释和测试请按第三方源码审阅。验收时只在受限容器里执行测试和业务二进制。原始会话没有开放目录复用。

| 文件 | 含义 |
| --- | --- |
| `runs/field-130/inputs.json` | 模型、档位、工具版本和命令选项、题包摘要、会话顺序以及计时和资源上限 |
| `runs/field-130/pilot.json` | 试跑的 24 个 ID 与证据摘要。展开至 19 档时保留同一份输入 |
| `runs/field-130/submissions/<id>/` | 变更文件、CLI 事件元数据、时间和原生用量。未改文件见 `field/tasks` |
| `runs/field-130/evaluations/<id>/` | 按次记录构建、测试、业务、负载，包含独立容器信息和原始响应，均为 gzip 压缩的 JSON |
| `runs/field-controls/` | 对照程序的原始记录。对照生成器在 `field/control`，汇总在 `runs/field-calibration.json` |
| `runs/field-diagnostics/` | [新增测试的探索性复核](diagnostic/README.md)，每次仅改变一个行为。该项不改主判定 |
| `reports/field-130/` | comparison、attempts、checks、performance、regressions、effort、tests、汇总 JSON 和报告 |
| `field/judge/` | 两个进程适配器、宿主机业务预期与评分、构建和运行脚本 |
| `field/report/` | 数据汇总与输出程序，每次都由原始记录生成 |

## 原始执行顺序

以下是本次实验实际采用的阶段顺序，便于审查。`prepare` 和 `--live-once` 属于新实验入口，调用原生模型会消耗账号额度。对已发布目录无需执行这些命令。已开始过的会话目录不得覆盖，启动器按目录跳过已开始项。新研究应使用独立的工作副本和新实验标识，并先核对账号当前可选档位。

1. `node field/calibrate.mjs run` 验证参考、原始和刻意保留错误的实现。`node field/plan.mjs prepare` 读取新鲜的本机可见清单并固定输入。此工程沿用 v1.2.0 中两套已登录 CLI 的文件路径配置，路径、账号和登录材料均不进仓库。
2. `node field/campaign.mjs pilot --live-once` 执行 4 个档位的 24 次独立开发。编码结束后执行 `node field/evaluate.mjs pilot`，最后 `node field/audit.mjs pilot` 重新核对试跑并记录准入条件。
3. `node field/campaign.mjs remaining --live-once` 检查试跑摘要并补 90 次。编码结束后依次执行 `node field/evaluate.mjs remaining` 和 `node field/audit.mjs all`。
4. 试跑后、其余 90 份仍在独立开发时，`node field/diagnostic/run.mjs freeze` 单独固定补充实验协议。完成所有主验收后，才运行 `node field/diagnostic/run.mjs run`。该实验只对封存代码的独立副本进行，不影响原始计时和正式判定。
5. `node field/report/generate.mjs write` 重建报告。`node field/report/render.cjs final` 需要本机 Chrome 与 Playwright，可通过 `CHROME_BIN` 和 `PLAYWRIGHT_PATH` 指定位置。它在浏览器离线模式下执行交互回归并从相同 HTML 打印九页 PDF。之后按最终发布的 Git 文件建立一次性清单。

本轮复核和早期外卖题互相独立。v1.2.1 的评分器调整与旧版复算入口见[修正记录](../history/v1.2.1.md)。
