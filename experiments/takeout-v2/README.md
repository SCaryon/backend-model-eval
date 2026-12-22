# 外卖交易与履约 v2 · 离线校准

[外卖交易与履约实验 · Gemini Medium 与 High 对照](high/REPORT.md) · [Medium 试测](medium/REPORT.md) · [离线校准](REPORT.md)

[查看校准结果、复核与限制](REPORT.md)

这是 [Issue #5](https://github.com/SCaryon/backend-model-eval/issues/5) 的试验目录。尚未纳入正式排名。所有订单都是合成输入，钱包和商家都是本地模拟服务。没有真实交易。

[一句话工单](TASK.md) · [业务契约](PRD.md) · [环境与预算](BOUNDS.md) · [仅供答题的起始包](starter.zip) · [验收程序](driver.py) · [校准实现](reference.go.txt)

## 独立运行

从本目录执行。Python 3.10 以上，Linux ARM64 Docker，需预先缓存 [run.py](run.py) 所列三份镜像。正式运行不会下载镜像和依赖。目录默认按仓库布局解析，工作文件在仓库 .local/takeout 内。Docker 运行需要宿主机管理 Docker 的权限。不要将裁判、参考解或整个仓库放进答题沙箱。

1. `python3 verify.py` 检查现有校准数据和题包，不启动容器。另用 `python3 test_judge.py` 运行裁判回归测试，需允许本机回环端口。
2. `python3 build.py reference` 以离线依赖构建参考服务，随后运行 `python3 run.py A:basic B:basic A:late B:late A:takeover B:takeover stock:basic late:late lease:takeover ddl:basic`。会以新记录覆盖当前目录同名结果，请在工作副本中复跑。
3. `python3 run.py A:performance B:performance rpc:performance` 串行测量三个配置，每个五轮。延迟受宿主机竞争和容器调度影响。
4. 只发 starter.zip 给开发者。收到解压后的交付，使用 `python3 dev.py 交付目录` 在独立数据库中运行自测和 Go 竞态检查。`python3 build.py grade 交付目录` 编译并运行四组黑盒验收，不覆盖校准记录。脚本输出的独立目录保存结果。自测结果与业务验收分开。项目未部署云服务，不要把本地模拟器暴露到外网。

## 两种并发方案与五种故障样本

A 用订单维度的 PostgreSQL 事务锁串行化同单修改，B 采用可串行化隔离级别和整笔事务重试。两者共享业务状态机、数据结构和工作队列。这样可以单独切换并发策略，也意味着这批样本不能证明裁判已经验证两套完全独立的工程架构。

| 配置 | 刻意改变的行为 | 期望检出 |
|---|---|---|
| stock | 读取旧库存后延迟覆盖写 | 跨副本库存不守恒 |
| late | 订单关闭后不补退迟到支付 | 钱包仍有实扣 |
| lease | 恢复任务时换用新事件键 | 退款重复生效 |
| ddl | 两台服务都无条件建表 | 冷启动无法双就绪 |
| rpc | 调下游期间占用数据库连接 | 健康商家下单尾延迟超标 |

每个试验独立创建内部网络、空 PostgreSQL 16、Redis 7、钱包和商家模拟器所在的裁判容器、两个应用容器。实例间共享存储，验收依赖外部行为。参考解还额外导出数据库余量用于审计。每组完成后清理本组容器和网络，不重置其他工作负载。

## 已知范围

- 主判关注可观察的实际结果。跨实例库存争抢、支付重放、部分退款、关单、丢回执与接管都有场景。有限采样不能证明任意时序下的一致性。
- 读压测中有 Redis 命令数和 API 最终余量的证据，不能仅据此断言 Redis 命中率。PG 连接上限为 20，性能差异不等于确认正在使用的连接峰值。
- 当前版本还没有覆盖所有非法输入、全套鉴权矩阵、任意迁移版本兼容、优雅停机和自测变异检出率。候选程序异常退出或裁判脚本中止要检查记录，不能直接判模型零分。
