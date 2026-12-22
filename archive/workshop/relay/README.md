# 中断恢复的子进程复核

在 15 档追加验收期间，有几套测试在模型自己的实现上通过，移到独立正常对照时却连续报 EOF。它们会重新启动测试程序，把保存的交接材料通过标准输入交给新进程。旧工具在每个进程的测试入口都读取一条 JSON 配置，先把交接材料读走了。子进程接着读就只剩文件结束符。可以对照 [旧入口](../business/reference.mjs)、[提交中的发送与接收](../../runs/workshop-160/submissions/astra62-high-restore-1/files/handoff_test.go.txt) 和原始记录。

另有[一套测试](../../runs/workshop-160/submissions/carbon-medium-restore-3/files/shift_handover_test.go.txt#L676-L686)在正常对照上连续三次报错，涉及旧文件而非子进程。[旧格式说明](../tasks/restore/docs/curation.md)要求拒绝空文件、截断和类型错误，未明确只有 Format 和 Room 的完整 JSON 对象能否代表空工作区。[原有读入逻辑](../tasks/restore/internal/bundle/legacy.go)将缺失的 Cut 和 Batches 按零值处理，测试则要求返回 ErrImage。这一分歧单独记录，不更改测试或旧格式约定，也不把它算进输入冲突。

## 如何排除工具干扰

1. 保留全部原判。正常对照失败的提交不能当作漏检，移植无效也不等于业务交付失败。这些追加提交产生于选题决定之后，不能影响选题。
2. [新入口](wrapper.go.txt)只在顶层测试进程读取运行配置。子进程保留自己的标准输入，从本次容器独有的临时目录读出相同的行为选择。每个进程单独登记触发次数，顶层在测试结束时合并并只输出一条标准判定标记。临时目录随容器回收。
3. [手写交接测试](child.go.txt)把八种检查全部放进子进程。先用原工具重现三次正常对照失败，再检查新工具能让正常用例通过并检出八种行为回退。保留普通单进程测试，核对同一组回退。验证两种运行方式下的父子进程计数相加均等于最终记录。
4. 对中断恢复的全部 57 份原提交重做测试移植，保留原始来源和八种行为。普通验收、原有测试、自测与竞态版也一并重跑供核对。源文件、测试和参考业务实现字节均不修改，只替换移植时的测试入口。各档的补充读数均使用同一份新工具。

## 复核原始记录

```bash
bash workshop/local.sh inspect astra62-high-restore-1 control 1
bash workshop/local.sh inspect relay-astra62-high-restore-1 control 1
bash workshop/local.sh inspect relay-check-before control 1
bash workshop/local.sh inspect relay-check-child abandon 1
bash workshop/local.sh inspect relay-check-plain abandon 1
bash workshop/local.sh inspect carbon-medium-restore-3 control 1
bash workshop/local.sh inspect relay-carbon-medium-restore-3 control 1
```

这些命令使用完整 ZIP 内的原始输出。`PROCESS_COUNTS` 后依次是子进程数、顶层触发数及子进程触发数。标记只统计工具能观察到的运行，不定位某一断言的因果关系。

这是根据真实提交发现问题后的补充复核。原始判定与本次复核分开存储，不对原始数据逐项择优替换，不重复计算开发样本或额度。[方案及输入摘要](../../runs/workshop-160/relay-plan.json) · [复核记录](../../runs/workshop-160/relay.json) · [逐份对比](../../reports/workshop-160/recovery.csv)
