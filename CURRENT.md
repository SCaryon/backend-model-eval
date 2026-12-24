# 历史评测索引

[返回正式题库](README.md) · [运行手册](experiments/bench/README.md)

这些实验使用各自当时的题面、客户端和裁判，成绩单独保存。

| 想了解的问题 | 资料 |
| --- | --- |
| 充电平台的红冲规则如何修订 | [双题更正](output/双题实测-Medium/audit/credit/README.md) · [八模型复测](output/充电平台复测-Medium/README.md) |
| 推理强度如何影响外卖履约 | [Medium 与 High](experiments/takeout-v2/high/REPORT.md) |
| 提示和工程裁剪如何影响排障 | [多端未读消融](output/多端未读-2x2/README.md) |
| 多模块迁移和混部如何验收 | [大仓库与迁移](output/新题修订与试跑/README.md) · [拆单履约](output/Gemini-Medium-拆单履约/README.md) |
| 评测器如何区分构建残留和功能失败 | [开源六题审计](reports/field-190/assessment.md) · [收件修复](v191/README.md) |
| 什么样的新增自测能发现回退 | [分片交接与低内存导出](reports/bench-180/README.md) · [存量工单](reports/workshop-160/README.md) |

## 从正式题库移出的工单

[三方对账](experiments/ledger-audit/)和[外卖履约](experiments/takeout-v2/)保留原工程。[遗留对账](experiments/legacy-pair/)的正式起始包和验收文件已[移入历史目录](archive/history/legacy-pair-B/)。复验历史交付请使用原版本的完整评测工程。

## 完整资料

- [历次发布记录](archive/README.md)和[旧题库总览](archive/overview.md)保留原报告与实验背景。
- [archive](archive/) 收纳早期框架、Go 工单、脚本和版本清单。需要逐字节复验旧版本时，请使用相应的 Git 标签。
- [reports](reports/) 保存正式报告，[runs](runs/) 保存历史运行证据，[output](output/) 保存专题交付。
