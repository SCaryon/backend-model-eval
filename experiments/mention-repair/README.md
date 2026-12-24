# 频道与私信的未读提醒修复

这是接入统一框架的离线试题，未加入正式七题清单。使用 [Mattermost 原问题](https://github.com/mattermost/mattermost/issues/41275) 报告所指的 [dee298c 版本](https://github.com/mattermost/mattermost/tree/dee298cebdb043ac3398c7e025ff7805715684c8/server)。旧服务始终运行原始代码。题目增加一个收件箱应用、数据库投递适配器、可追溯历史和灰度发布协议。它们是本项目设计的业务变体。本地会真实编译并启动原服务，通过 HTTP 在频道和私信复现，随后核对移动端接口、桌面明细与团队汇总。

候选人只收 starter.zip。工单见 [TASK.md](starter/TASK.md)，运行与支持边界见 [值班手册](starter/README.md)。压缩包附上原项目 api4、app、sqlstore 和 model 中的按 .go.txt 保存的非测试顶层 Go 源文件，供诊断原服务口径。原版构建使用本地完整 server 源码。原服务、外部依赖和测试不计入可编辑业务行数。只在本地生成第三方源码包，原始许可随包附带。

## 准备与复验

以下命令均在仓库根目录执行，已在 Apple Silicon、Linux arm64 容器环境验证，要求 Python 3.9+、Go 1.24.3 和 Docker。使用项目已有的固定 Go 1.24.3、PostgreSQL 16 镜像，摘要见 judge/lab.py。所有验收在无外部网络的专用容器中运行。构建目标架构取自 Go 容器镜像，另支持选择 amd64，尚未在该架构实跑。默认缓存位于仓库根目录下的 .local/unread-pilot，可以通过 INBOX_CACHE 指定独立空目录。每次使用新的输出路径。

```sh
# 首次准备时允许获取上游源码和依赖。已有缓存时省略 --fetch
python3 -B experiments/mention-repair/judge/prepare.py --fetch --out .local/repair-bundle
python3 -B experiments/mention-repair/judge/test_pipeline.py
# 在干净副本中叠加维护者参考修复
unzip -q .local/repair-bundle/starter.zip -d .local/repair-example
cp -R experiments/mention-repair/reference/internal/. .local/repair-example/internal/
python3 -B experiments/bench/cli.py grade mention-repair .local/repair-example --out .local/repair-grade
python3 -B experiments/bench/cli.py replay .local/repair-grade --out .local/repair-replay
```

维护者也可用 judge/upstream.py 复现旧端故障，用 judge/calibrate.py --out 新目录 和 judge/stress.py --out 新文件 验证手写对照。这些诊断不作为交付成绩。部署依赖使用固定源码、固定 Go 版本与本地缓存。生成 ZIP 时只格式化依赖的临时副本，原版参考源码保留原字节。实际收件以 [candidate.json](candidate.json) 对应的冻结 ZIP 为准。旧 judge/grade.py 入口转发到统一 CLI。

## 判分与证据

- 业务、编译和自测均须通过。21 组各使用独立 PostgreSQL 实例和合成历史，另 1 组在原始 Mattermost 进程中运行真实 HTTP 场景。前 21 组用精简的旧端表结构，事件预期由独立脚本从发出的操作计算。旧版 API 检查用到真正的数据库迁移与原服务。客户端请求和样本均为本机合成，不使用真实用户或第三方消息。
- 统一判定在 scores.json 和 job-01/grade.json。groups 保存 22 组的实测情况，go_test 和 selfTests 记录已执行的自测，不能替代自测检出率。试题内部先按通过组数等权折算百分制，再以起始工程 5/22 的原始分 23 做归一化。合规或编译失败为 0，未通过不授满分。该分数仅供校准，不上正式榜。
- 原始版与参考版跑所有组。每个错误对照跑基本流程和指定的目标组，只有基本流程成功且目标组给出业务反例，才算校准通过。校准输出的 expected_behavior 表示符合校准预期。参赛提交不使用该字段。
- 这里不评估未覆盖的正式生产能力。旧端写入适配器覆盖固定成员与普通消息，旧移动端实际发帖、删除和读未读数，多人频道的正文与回复同时走原版接口，超前回执和补传事件另用合成历史覆盖。回退指撤下收件箱进程，保留旧服务与事实记录，随后重启追平。暂未涉及正式调度、跨平台计时或外网榜单。复验不消耗模型额度。
