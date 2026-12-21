# v1.9 复核指南

从项目根目录运行。阅读 [总体方案](../v1.9-后端模型换代评测方案.md)、[本轮协议](../protocol.md)、[来源版本](../sources/pins.json) 和 [逐份结果](../../reports/field-190/README.md)。程序依赖 Node.js 标准库，开发机使用 Node 23。成品 HTML 可离线自用。原始证据以私有研究复核为限，材料中保留了各项目的 LICENSE。

## 仅核算，零模型调用

```sh
node --test v19/report/score.test.mjs
node v19/report/audit.mjs controls
node v19/runner/judge.mjs verify
node v19/report/build.mjs verify
node v19/report/audit.mjs verify
```

这些命令不会请求模型、运行候选人的程序或连接服务。它们检查工单输入、对照快照及断言、会话去重与时间、提交差异、验收输入、匿名结果以及重算的 HTML、CSV 和 Markdown。末项检查交付文件范围与摘要。摘要只能发现材料变化，不能单独证明远程实际型号和运行平台可信。

在 `runs/field-190` 中，`materials.json.gz` 包含按文件内容去重的十二份离线快照，`inputs.json` 固定工单、配置和各文件摘要。`controls` 为四组对照。`submissions` 的代码放在 `files` 下并加 `.txt` 后缀。模型和人的完整会话均未收录。`anonymous.json` 和 `evidence` 为按匿名编号冻结的原判和逐次原始结果。`residue.json` 仅保存额外文件的分类、数量和摘要。`diagnostic` 单独保存去掉可识别构建产物后的验收。两种结果并列。无法确定是不是构建产物的文件不享受该项另验。

## 用原题和提交重新执行测试

需要 Linux arm64 Docker 环境和已缓存的 [指定 Go 基础镜像](../runner/Builder)。在干净工作区运行，离线解包到 `.local/real19/work`。如果已有快照不同则立即停止。容器构建与执行均关闭网络。测试输出写入系统临时目录，不覆盖原判。

```sh
node v19/report/replay.mjs controls im3
node v19/report/replay.mjs case "$(node -p 'require("./runs/field-190/anonymous.json").verdicts.find(x=>x.status==="ready").id')"
```

也可以将第二个参数改成 `all` 或指定 [逐份记录](../../reports/field-190/trials.csv) 中的匿名编号。命令复用已提交的代码，不重新调用开发者。第一条命令重建旧版、合并版、等价改写及定向错解。第二条命令运行含自测、独立验收和测试移植，逐项检查运行结果与已存记录是否一致。竞态检查只代表这些执行路径。

## 实验时序

1. `sources/assemble.mjs` 从固定提交提取包，`sources/bundle.mjs` 归档。`controls/run.mjs` 在发题前完成旧版与正反例校准。`runner/plan.mjs` 冻结任务、程序、运行上限与可用档位。
2. `runner/campaign.mjs` 与 `runner/collect.mjs` 在独立目录调用真实开发客户端。这是唯一消耗开发模型额度的环节。已运行的目录不重开。复核无需此步骤。
3. 提交全部封存后，用 `report/artifacts.mjs` 核查目录，再用 `runner/judge.mjs` 对匿名输入验收。`artifacts.mjs` 中的补充路径在主判冻结后单独进行。既不修改原判，也不替换任何实现。
4. `report/score.mjs` 按任务做完整配对。`report/build.mjs` 生成观众页和开发者表格。额外复核只解释本次结果和后续改进，不补算为预先约定的指标。

[后续正式抽样框](sampling.md)
