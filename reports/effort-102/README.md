# 外卖订单服务 · 19 档独立交付

2026 年 12 月 17 日　·　v1.2.0　·　[题面](../../runs/matrix-102/task/TASK.md)　[交互报告](index.html)　[PDF](../../output/pdf/后端模型评测-v1.2.0.pdf)　[汇总表](comparison.csv)

4 款模型各档分别重新开发一次。收到 19/19 份提交，19 份完成外部验收。业务 28 项全部通过 19 份，4 项交接全部通过 19 份，12 项类型检查全部通过 19 份。自带测试有 18 份可稳定计分，其中 12 份检出全部八种缺陷。

## 本轮如何选

要求业务全过、环境核验通过、实现和测试均交付且自测稳定。交接与类型扩展单列。以下展示各条件下开发用时最短的一次交付。

| 附加条件 | 入选 | 本轮最短 | 秒 |
| --- | ---: | --- | ---: |
| 不限检出数 | 18 | GPT-6.2 Astra Low | 81.2 |
| 至少检出 7 项 | 16 | GPT-6.2 Astra Medium | 98.9 |
| 至少检出 8 项 | 12 | GPT-6.3 Astra Low | 102.4 |

同一题面、每档单次开发，开发用时包括 CLI 等待与自测，外部验收时间另计。GPT 通过 Codex，Gemini 通过 agy，工具、计量方式与同名推理档位都可能不同。这些数据仅适合选择下一轮复测候选。

全部受测提交都通过了 28 项业务检查。仅凭这个总分无法在它们之间选档。下面同时比较测试覆盖、通知恢复和中断期间的请求压力。

在业务、交接、类型检查都通过且自测检出 8 项的 12 份完整交付中，侧重点不同，可以从下表选复测对象。每项取本次观测最小值，同值时按开发时间排序。

| 侧重点 | 组合 | 开发秒 | 恢复秒 | 暂停调用 | 平均每单调用 |
| --- | --- | ---: | ---: | ---: | ---: |
| 更快交付 | GPT-6.3 Astra Low | 102.4 | 7.925 | 530 | 4.42 |
| 更快收齐回执、中断时更少请求 | Gemini 4 Neon High | 727.1 | 0.876 | 11 | 0.09 |

通知暂停 20 秒，恢复后需在 60 秒内补齐 120 单，之后再观察 120 秒。两项指标应结合下游限流和延迟要求一起看。

## 逐份结果

点击组合查看实现，点击自测成绩查看模型提交的测试。恢复用时按解除暂停到最后一份已核实回执计算，暂停调用越少表示中断期间的请求压力越小。

| 组合 | 状态 | 开发秒 | 业务 | 自测 | 交接 | 类型 | 恢复秒 | 暂停调用 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [Gemini 4 Carbon Medium](../../runs/matrix-102/carbon-medium/service.go.txt) | 已核验 · 完整 | 1024.6 | 28/28 | [8/8](../../runs/matrix-102/carbon-medium/service_test.go.txt) | 4/4 | 12/12 | 1.461 | 11 |
| [Gemini 4 Neon Medium](../../runs/matrix-102/neon-medium/service.go.txt) | 已核验 · 完整 | 408.2 | 28/28 | [7/8](../../runs/matrix-102/neon-medium/service_test.go.txt) | 4/4 | 12/12 | 2.886 | 8 |
| [GPT-6.2 Astra Medium](../../runs/matrix-102/astra62-medium/service.go.txt) | 已核验 · 完整 | 98.9 | 28/28 | [7/8](../../runs/matrix-102/astra62-medium/service_test.go.txt) | 4/4 | 12/12 | 7.993 | 763 |
| [GPT-6.3 Astra Medium](../../runs/matrix-102/astra63-medium/service.go.txt) | 已核验 · 完整 | 161.2 | 28/28 | [8/8](../../runs/matrix-102/astra63-medium/service_test.go.txt) | 4/4 | 12/12 | 7.979 | 763 |
| [Gemini 4 Carbon Low](../../runs/matrix-102/carbon-low/service.go.txt) | 已核验 · 完整 | 288.1 | 28/28 | [6/8](../../runs/matrix-102/carbon-low/service_test.go.txt) | 4/4 | 12/12 | 0.723 | 11 |
| [Gemini 4 Neon Low](../../runs/matrix-102/neon-low/service.go.txt) | 已核验 · 完整 | 202.4 | 28/28 | [7/8](../../runs/matrix-102/neon-low/service_test.go.txt) | 4/4 | 12/12 | 3.917 | 894 |
| [GPT-6.2 Astra Low](../../runs/matrix-102/astra62-low/service.go.txt) | 已核验 · 完整 | 81.2 | 28/28 | [5/8](../../runs/matrix-102/astra62-low/service_test.go.txt) | 4/4 | 12/12 | 4.990 | 813 |
| [GPT-6.3 Astra Low](../../runs/matrix-102/astra63-low/service.go.txt) | 已核验 · 完整 | 102.4 | 28/28 | [8/8](../../runs/matrix-102/astra63-low/service_test.go.txt) | 4/4 | 12/12 | 7.925 | 530 |
| [Gemini 4 Carbon High](../../runs/matrix-102/carbon-high/service.go.txt) | 已核验 · 完整 | 1277.9 | 28/28 | [7/8](../../runs/matrix-102/carbon-high/service_test.go.txt) | 4/4 | 12/12 | 2.190 | 14 |
| [Gemini 4 Neon High](../../runs/matrix-102/neon-high/service.go.txt) | 已核验 · 完整 | 727.1 | 28/28 | [8/8](../../runs/matrix-102/neon-high/service_test.go.txt) | 4/4 | 12/12 | 0.876 | 11 |
| [GPT-6.2 Astra High](../../runs/matrix-102/astra62-high/service.go.txt) | 已核验 · 完整 | 165.4 | 28/28 | [8/8](../../runs/matrix-102/astra62-high/service_test.go.txt) | 4/4 | 12/12 | 7.921 | 530 |
| [GPT-6.3 Astra High](../../runs/matrix-102/astra63-high/service.go.txt) | 已核验 · 完整 | 337.9 | 28/28 | [8/8](../../runs/matrix-102/astra63-high/service_test.go.txt) | 4/4 | 12/12 | 3.931 | 735 |
| [Gemini 4 Neon XHigh](../../runs/matrix-102/neon-xhigh/service.go.txt) | 已核验 · 完整 | 1010.2 | 28/28 | [8/8](../../runs/matrix-102/neon-xhigh/service_test.go.txt) | 4/4 | 12/12 | 5.283 | 81 |
| [GPT-6.2 Astra XHigh](../../runs/matrix-102/astra62-xhigh/service.go.txt) | 已核验 · 25 秒限时，另行复核 | 412.7 | 28/28 | [补测 8/8](../../runs/matrix-102/astra62-xhigh/service_test.go.txt) | 4/4 | 12/12 | 7.915 | 530 |
| [GPT-6.3 Astra XHigh](../../runs/matrix-102/astra63-xhigh/service.go.txt) | 已核验 · 完整 | 697.6 | 28/28 | [8/8](../../runs/matrix-102/astra63-xhigh/service_test.go.txt) | 4/4 | 12/12 | 7.913 | 530 |
| [GPT-6.2 Astra Max](../../runs/matrix-102/astra62-max/service.go.txt) | 已核验 · 完整 | 1293.8 | 28/28 | [8/8](../../runs/matrix-102/astra62-max/service_test.go.txt) | 4/4 | 12/12 | 7.548 | 65 |
| [GPT-6.3 Astra Max](../../runs/matrix-102/astra63-max/service.go.txt) | 已核验 · 完整 | 789.3 | 28/28 | [8/8](../../runs/matrix-102/astra63-max/service_test.go.txt) | 4/4 | 12/12 | 3.921 | 735 |
| [GPT-6.2 Astra Ultra](../../runs/matrix-102/astra62-ultra/service.go.txt) | 已核验 · 完整 | 333.2 | 28/28 | [8/8](../../runs/matrix-102/astra62-ultra/service_test.go.txt) | 4/4 | 12/12 | 7.934 | 530 |
| [GPT-6.3 Astra Ultra](../../runs/matrix-102/astra63-ultra/service.go.txt) | 已核验 · 完整 | 742.0 | 28/28 | [8/8](../../runs/matrix-102/astra63-ultra/service_test.go.txt) | 4/4 | 12/12 | 1.524 | 225 |

### 需要留意的记录

- GPT-6.2 Astra XHigh　25 秒限时，另行复核

### 自测能区分什么

在对照稳定的提交中，下列预置缺陷未获得检出分。

- Gemini 4 Neon Medium · 待核实标成已付（触发未检出）
- GPT-6.2 Astra Medium · 响应金额错误（触发未检出）
- Gemini 4 Carbon Low · 待核实标成已付（触发未检出）
- Gemini 4 Carbon Low · 扣款重试换键（未触发）
- Gemini 4 Neon Low · 待核实标成已付（触发未检出）
- GPT-6.2 Astra Low · 响应金额错误（触发未检出）
- GPT-6.2 Astra Low · 待核实标成已付（触发未检出）
- GPT-6.2 Astra Low · 已付回退（触发未检出）
- Gemini 4 Carbon High · 待核实标成已付（触发未检出）

一致改名对照中，18 份未稳定通过，其中 17 份检出了重试换键。题面明确规定了键名，检查格式也是有效断言。仅凭这两项结果，不能认定测试还直接检查了重复扣款。实扣次数由外部验收独立核对。


### 25 秒限时与补测

原框架对每次 Go 测试设置 25 秒上限，公开题面未规定这一限制。对触及上限的组合，保留原始判定，用原实现和诊断镜像将上限放宽到 120 秒。每份补测运行原始套件一次，再完整做 30 次对照和缺陷诊断。主表中缺失的检出数不计为零。补测单列，未参与上方筛选，详见[补测明细](extended.csv)。

| 组合 | 120 秒内原实现 | 耗时秒 | 补测检出 | 待复核项 |
| --- | --- | ---: | ---: | ---: |
| GPT-6.2 Astra XHigh | 通过 | 26.330 | 8/8 | 0 |

## 规则与记录

- **支付超时**　[38 项记录](payment.csv)中通过 38 项，立即重试仍返回 202 的有 14 项。客户延后重试必须成功，平台流水必须只实扣一次、履约一次。立即成功和仍在处理都按真实状态判定。
- **自测检出**　正常对照和 8 种预置缺陷分别在独立进程中运行 3 次，另做 3 次一致改名对照。换键只发生在同一模拟钱包、同一订单的重复调用。必须实际触发、出现稳定的失败测试和共同断言才能得分。[自测记录](tests.csv)区分未触发、触发未检出和待复核。
- **交接**　每份提交独立验证历史订单接管与参考旧版回切，固定同一套付款及通知业务键。另做[同题双向替换](switch.csv)，同实现重启通过 38/38，符合对照前提的直接替换通过 60/60，排除 0 次。由平台复用首次键的独立对照通过 60/60。
- **执行范围**　[1127 次计入统计的场景](summary.json)，1127 份数据库，1418 个服务容器，另有 570 次测试诊断和 31 次限时补测。每个 CLI 同时最多 3 个独立会话，单次上限 45 分钟。主验收最多 5 份交错执行，每个服务容器 2 CPU、512 MiB，资源共享可能影响时间。
- **型号依据**　7 份由 CLI 回报具体型号，12 份仅记录请求的型号和档位，未独立验证云端版本。见[采集与对照表](comparison.csv)。
- **排除的环境记录**　GPT-6.2 Astra Low 首轮「旧实例迟到回执」出现 SQLite 数据库锁冲突（执行编号 95d70ca4-8df9-4513-abcf-6e680fb88bc6）。整组 39 项排除，使用同一镜像和判定程序在新库重做全部场景。模型仅作答一次。原事件、数据库和判定保留在完整包的 runs/matrix-102/invalid-astra62-low，异常堆栈中的本机路径已移除。
- **隔离复核**　GPT-6.2 Astra Low 的环境检查原始通过 6/7。旧进程退出时，平台还丢弃了 1 次只读查询，导致原断言“丢弃请求总数恰好一次”不成立。对全部提交按请求类型、代次和事件顺序核验，旧写入和回执分别丢弃一次，期间无生效写入，最终扣款和通知各一次。复核后环境合格，纳入筛选。[逐项表](cases.csv)并列原判和复核状态。
- **证据**　[主验收及交接](cases.csv) · [逐单回执](orders.csv) · [类型对照](shapes.csv) · [运行配置](../../runs/matrix-102/inputs.json) · [完整离线包](https://github.com/SCaryon/backend-model-eval/releases/tag/v1.2.0)
- **与历史结果的关系**　[v1.1.0 勘误](errata.md)列出了旧版换键计数和支付重试两处误判。新一轮要求提交测试并明确旧版业务键，判定规则同步更新。两轮交付不同，不直接计算名次升降或性能提升。
