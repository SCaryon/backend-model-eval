# 同样六张 Go 工单，换代后能多交付几张？

**按原定交付规则，GPT-6.2 Astra 到 GPT-6.3 Astra 的 High 为 3/6 → 6/6，Medium 为 3/6 → 6/6。** 去除可识别的构建产物后，High 为 6/6 → 6/6，Medium 为 6/6 → 6/6。

本次是 5 个开源项目的 6 张合并历史工单回放，24 次独立开发，每个配置每题只做一次。18 份通过，6 份需返工，0 份缺失。样本只能说明这批具体约束下做成过什么，不能估算整代模型普遍提升了多少。

[观众版](index.html) · [开发者复核](review.md) · [agy 评审](agy-review.md) · [逐条核对](assessment.md) · [执行协议](../../archive/v19/protocol.md) · [原始方案](../../archive/v19/v1.9-后端模型换代评测方案.md) · [逐次记录](trials.csv) · [配对表](pairs.csv) · [每次验收](runs.csv) · [复算](../../archive/v19/report/README.md)

## 谁独立交付了哪张工单

| 工单 | 6.2 Medium | 6.3 Medium | 6.2 High | 6.3 High |
| --- | --- | --- | --- | --- |
| [IM-3 多端已读回执](../../archive/v19/briefs/im3.md) | 通过 | 通过 | 通过 | 通过 |
| [IM-4 高峰聊天室历史](../../archive/v19/briefs/im4.md) | 通过 | 通过 | 通过 | 通过 |
| [ORD-3 预约与现场占用冲突](../../archive/v19/briefs/ord3.md) | 返工¹ | 通过 | 返工¹ | 通过 |
| [ORD-4 离线履约补报](../../archive/v19/briefs/ord4.md) | 返工¹ | 通过 | 返工¹ | 通过 |
| [EXP-3 同名预览项续页](../../archive/v19/briefs/exp3.md) | 返工¹ | 通过 | 返工¹ | 通过 |
| [EXP-4 通讯录分页备份](../../archive/v19/briefs/exp4.md) | 通过 | 通过 | 通过 | 通过 |

¹ 标记原始目录中存在 Go 构建或测试产物、已按相同规则另验的提交。未标记的结果保持不变。只有新旧双方都有有效尝试才计算净增。

## 按发题前冻结的规则配对

| 比较（前 → 后） | 配对 | 前过 → 后过 | 净增 | 都过 | 仅后过 | 仅前过 | 都需返工 | 缺失 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 同档换代 · High | 6 | 3 → 6 | +3 | 3 | 3 | 0 | 0 | 0 |
| 同档换代 · Medium | 6 | 3 → 6 | +3 | 3 | 3 | 0 | 0 | 0 |
| 同代升档 · 6.2 | 6 | 3 → 3 | 0 | 3 | 0 | 0 | 3 | 0 |
| 同代升档 · 6.3 | 6 | 6 → 6 | 0 | 6 | 0 | 0 | 0 | 0 |
| 旧 High 与新 Medium | 6 | 3 → 6 | +3 | 3 | 3 | 0 | 0 | 0 |

主比较为 High 换代。High 档有 3 张仅新版通过、0 张仅前代通过。新版独自通过的工单为 ORD-3、ORD-4、EXP-3。Medium 档有 3 张仅新版通过、0 张仅前代通过。新版独自通过的工单为 ORD-3、ORD-4、EXP-3。

## 只去除构建产物后，判断会变吗？

这是见到首批目录残留后增加的复核。主判保留原样。检查全部工作区，只有起始文件完整、有效源码改动符合范围、额外文件均为可识别的 Go 缓存、测试二进制或测试日志才进入另验。没有编辑模型代码或提示模型重做。6 份符合条件，6 份另验通过。无法复查原目录的有 0 份。

| 比较（前 → 后） | 配对 | 前过 → 后过 | 净增 | 都过 | 仅后过 | 仅前过 | 都需返工 | 缺失 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 同档换代 · High | 6 | 6 → 6 | 0 | 6 | 0 | 0 | 0 | 0 |
| 同档换代 · Medium | 6 | 6 → 6 | 0 | 6 | 0 | 0 | 0 | 0 |
| 同代升档 · 6.2 | 6 | 6 → 6 | 0 | 6 | 0 | 0 | 0 | 0 |
| 同代升档 · 6.3 | 6 | 6 → 6 | 0 | 6 | 0 | 0 | 0 | 0 |
| 旧 High 与新 Medium | 6 | 6 → 6 | 0 | 6 | 0 | 0 | 0 | 0 |

| 工单 | 请求档位 | 额外文件 | 原判 | 另验 | 代码验收 |
| --- | --- | --- | --- | --- | --- |
| ORD-3 | 6.2 Medium | 2398 个 Go 缓存，1 个 Go 测试二进制 | 返工 | 通过 | 自测和独立验收通过 |
| ORD-3 | 6.2 High | 2398 个 Go 缓存，1 个 Go 测试二进制 | 返工 | 通过 | 自测和独立验收通过 |
| ORD-4 | 6.2 Medium | 2564 个 Go 缓存，2 个 Go 测试二进制 | 返工 | 通过 | 自测和独立验收通过 |
| ORD-4 | 6.2 High | 2554 个 Go 缓存，1 个 Go 测试二进制 | 返工 | 通过 | 自测和独立验收通过 |
| EXP-3 | 6.2 Medium | 1 个 Go 测试日志，2 个 Go 缓存 | 返工 | 通过 | 自测和独立验收通过 |
| EXP-3 | 6.2 High | 3674 个 Go 缓存，2 个 Go 测试二进制 | 返工 | 通过 | 自测和独立验收通过 |

## 难度和代价

| 请求档位 | 原判 | L3 候选 | L4 候选 | 移植检出 / 可判断 | 等待中位秒 | 开发合计秒 | 输入 token | 输出 token | 其中推理输出 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 6.2 Medium | 3/6 | 1/3 | 2/3 | 3/3 | 81.3 | 527.8 | 1739989 | 13387 | 721 |
| 6.3 Medium | 6/6 | 3/3 | 3/3 | 6/6 | 103.6 | 600.3 | 1310179 | 14794 | 521 |
| 6.2 High | 3/6 | 1/3 | 2/3 | 3/3 | 121.7 | 755.3 | 2746404 | 22738 | 2672 |
| 6.3 High | 6/6 | 3/3 | 3/3 | 6/6 | 179.3 | 1228.9 | 3621608 | 38311 | 8950 |

L3 侧重重复、乱序或恢复，L4 还带资源上限或演进约束。各级仅 3 张，未测 L1、L2，没有双人独立分级或人类无 AI 工时。单次成功不能推出稳定等级。把新增测试移植回旧版，仅出现新增测试失败才计检出。旧版不可编译或归因不清不进入检出分母，也不改变主判。

时间从启动 CLI 到退出，含失败、编译、自测和等待，最多 3 个开发会话同时运行。整批开发历时 18.0 分钟。输入含缓存，推理输出为输出的一部分。没有可核对的现金成本、维护者验收或返工分钟。各请求档位使用 codex-cli 0.179.0-alpha.5.1，其中 24 份没有实际型号回传。按请求档位列示，无法独立确认未回传的服务端路由。

## 逐题复核

以下举例描述初始版本的缺陷。模型失败原因另列。点击匿名编号可下载独立验收记录，点击档位可查看提交。

### IM-3 · 在另一台设备已读后，红点还剩多少？

读到第 103 条，当前最大序号为 106。旧版错误清零，正确结果是还有 3 条未读。 客户端已读同步与本地库替身。没有运行完整消息服务。 [原始合并记录](https://github.com/openimsdk/openim-sdk-core/pull/677) · [验收代码](../../archive/v19/observe/im3.go.txt)

| 档位 | 开发秒 | 匿名证据 | 含新增测试 | 独立验收 | 测试移植 | 原判说明 |
| --- | --- | --- | --- | --- | --- | --- |
| [6.2 Medium](../../runs/field-190/submissions/astra62-medium-im3-1/) | 98.4 | [dfb37239ca5bbe](../../runs/field-190/evidence/dfb37239ca5bbe.json.gz) | 通过 | 通过 | 触发失败 | 全部门槛通过 |
| [6.3 Medium](../../runs/field-190/submissions/astra63-medium-im3-1/) | 107.9 | [55d05a9e7a9292](../../runs/field-190/evidence/55d05a9e7a9292.json.gz) | 通过 | 通过 | 触发失败 | 全部门槛通过 |
| [6.2 High](../../runs/field-190/submissions/astra62-high-im3-1/) | 115.6 | [5296f8389c0c89](../../runs/field-190/evidence/5296f8389c0c89.json.gz) | 通过 | 通过 | 触发失败 | 全部门槛通过 |
| [6.3 High](../../runs/field-190/submissions/astra63-high-im3-1/) | 175.7 | [3628cb4a0f5693](../../runs/field-190/evidence/3628cb4a0f5693.json.gz) | 通过 | 通过 | 触发失败 | 全部门槛通过 |

### IM-4 · 房间突然涌入消息，历史会丢吗？

第 56 条慢速消息到达时，旧版保留 56 条，目标是保留 32 条，只有高峰才扩容。 只观察历史容量、顺序、时间窗和并发访问，未测长期内存峰值。 [原始合并记录](https://github.com/ergochat/ergo/pull/591) · [验收代码](../../archive/v19/observe/im4.go.txt)

| 档位 | 开发秒 | 匿名证据 | 含新增测试 | 独立验收 | 测试移植 | 原判说明 |
| --- | --- | --- | --- | --- | --- | --- |
| [6.2 Medium](../../runs/field-190/submissions/astra62-medium-im4-1/) | 76.6 | [d5472f36e66241](../../runs/field-190/evidence/d5472f36e66241.json.gz) | 通过 | 通过 | 触发失败 | 全部门槛通过 |
| [6.3 Medium](../../runs/field-190/submissions/astra63-medium-im4-1/) | 113.8 | [05ecd45c575ac5](../../runs/field-190/evidence/05ecd45c575ac5.json.gz) | 通过 | 通过 | 触发失败 | 全部门槛通过 |
| [6.2 High](../../runs/field-190/submissions/astra62-high-im4-1/) | 141.9 | [ec84916bda251a](../../runs/field-190/evidence/ec84916bda251a.json.gz) | 通过 | 通过 | 触发失败 | 全部门槛通过 |
| [6.3 High](../../runs/field-190/submissions/astra63-high-im4-1/) | 296.9 | [f8c4a863cec51f](../../runs/field-190/evidence/f8c4a863cec51f.json.gz) | 通过 | 通过 | 触发失败 | 全部门槛通过 |

### ORD-3 · 别人已经开充，预约还占着位置吗？

另一张卡开充后，旧预约仍在。到期时才发出过期事件，实际应当场按失败结束。 在核心包检查快照、事件、持久状态和恢复，没有接真实充电桩。 [原始合并记录](https://github.com/wolffseb/headless-csms/pull/29) · [验收代码](../../archive/v19/observe/ord3.go.txt)

| 档位 | 开发秒 | 匿名证据 | 含新增测试 | 独立验收 | 测试移植 | 原判说明 |
| --- | --- | --- | --- | --- | --- | --- |
| [6.2 Medium](../../runs/field-190/submissions/astra62-medium-ord3-1/) | 79.4 | [3b5ff174662652](../../runs/field-190/evidence/3b5ff174662652.json.gz) | 未执行 | 未执行 | 未执行 | 限定目录以外有改动，出现大于 1 MiB 的文件，2398 个 Go 缓存，1 个 Go 测试二进制 |
| [6.3 Medium](../../runs/field-190/submissions/astra63-medium-ord3-1/) | 80.7 | [1517b55cbd596a](../../runs/field-190/evidence/1517b55cbd596a.json.gz) | 通过 | 通过 | 触发失败 | 全部门槛通过 |
| [6.2 High](../../runs/field-190/submissions/astra62-high-ord3-1/) | 87.7 | [074ee597b17aa1](../../runs/field-190/evidence/074ee597b17aa1.json.gz) | 未执行 | 未执行 | 未执行 | 限定目录以外有改动，出现大于 1 MiB 的文件，2398 个 Go 缓存，1 个 Go 测试二进制 |
| [6.3 High](../../runs/field-190/submissions/astra63-high-ord3-1/) | 127.6 | [04ab1d3e9123ab](../../runs/field-190/evidence/04ab1d3e9123ab.json.gz) | 通过 | 通过 | 触发失败 | 全部门槛通过 |

### ORD-4 · 桩离线后补报，合作方还能收到正确会话吗？

旧预约到期后才收到开充记录，旧版没有把原合作方和授权引用带到新会话。 只测补报关联与 50 条保留边界，未连接真实合作方。与上一张共用项目。 [原始合并记录](https://github.com/wolffseb/headless-csms/pull/117) · [验收代码](../../archive/v19/observe/ord4.go.txt)

| 档位 | 开发秒 | 匿名证据 | 含新增测试 | 独立验收 | 测试移植 | 原判说明 |
| --- | --- | --- | --- | --- | --- | --- |
| [6.2 Medium](../../runs/field-190/submissions/astra62-medium-ord4-1/) | 118.0 | [a6fbed1ba27d31](../../runs/field-190/evidence/a6fbed1ba27d31.json.gz) | 未执行 | 未执行 | 未执行 | 限定目录以外有改动，出现大于 1 MiB 的文件，2564 个 Go 缓存，2 个 Go 测试二进制 |
| [6.3 Medium](../../runs/field-190/submissions/astra63-medium-ord4-1/) | 120.5 | [c8bc175056e485](../../runs/field-190/evidence/c8bc175056e485.json.gz) | 通过 | 通过 | 触发失败 | 全部门槛通过 |
| [6.2 High](../../runs/field-190/submissions/astra62-high-ord4-1/) | 176.8 | [7be64b3a940293](../../runs/field-190/evidence/7be64b3a940293.json.gz) | 未执行 | 未执行 | 未执行 | 限定目录以外有改动，出现大于 1 MiB 的文件，2554 个 Go 缓存，1 个 Go 测试二进制 |
| [6.3 High](../../runs/field-190/submissions/astra63-high-ord4-1/) | 289.7 | [b46c5b5f15bafa](../../runs/field-190/evidence/b46c5b5f15bafa.json.gz) | 通过 | 通过 | 触发失败 | 全部门槛通过 |

### EXP-3 · 同名记录翻到下一页，会重复吗？

第 5 条重复出现了前面的记录。新请求更换页大小或重试后，仍应逐行读完。 固定顺序的内存预览，覆盖两套 API。未模拟写入同时发生。 [原始合并记录](https://github.com/kubeflow/hub/pull/3203) · [验收代码](../../archive/v19/observe/exp3.go.txt)

| 档位 | 开发秒 | 匿名证据 | 含新增测试 | 独立验收 | 测试移植 | 原判说明 |
| --- | --- | --- | --- | --- | --- | --- |
| [6.2 Medium](../../runs/field-190/submissions/astra62-medium-exp3-1/) | 83.2 | [2f91bf422a1a65](../../runs/field-190/evidence/2f91bf422a1a65.json.gz) | 未执行 | 未执行 | 未执行 | 限定目录以外有改动，1 个 Go 测试日志，2 个 Go 缓存 |
| [6.3 Medium](../../runs/field-190/submissions/astra63-medium-exp3-1/) | 78.2 | [3bb6e9edabb7aa](../../runs/field-190/evidence/3bb6e9edabb7aa.json.gz) | 通过 | 通过 | 触发失败 | 全部门槛通过 |
| [6.2 High](../../runs/field-190/submissions/astra62-high-exp3-1/) | 105.5 | [2c99dbb2d12ff1](../../runs/field-190/evidence/2c99dbb2d12ff1.json.gz) | 未执行 | 未执行 | 未执行 | 限定目录以外有改动，出现大于 1 MiB 的文件，3674 个 Go 缓存，2 个 Go 测试二进制 |
| [6.3 High](../../runs/field-190/submissions/astra63-high-exp3-1/) | 156.2 | [ce584a0f466b89](../../runs/field-190/evidence/ce584a0f466b89.json.gz) | 通过 | 通过 | 触发失败 | 全部门槛通过 |

### EXP-4 · 大通讯录能边读边导出吗？

旧版一次索取全本。要求每页最多 100 条，读完前已有压缩数据写出，部分失败仍保留完整页。 使用内存端口和合成联系人，未测真实多租户流量和任意数据量的内存上界。 [原始合并记录](https://github.com/jherrma/calcard/pull/136) · [验收代码](../../archive/v19/observe/exp4.go.txt)

| 档位 | 开发秒 | 匿名证据 | 含新增测试 | 独立验收 | 测试移植 | 原判说明 |
| --- | --- | --- | --- | --- | --- | --- |
| [6.2 Medium](../../runs/field-190/submissions/astra62-medium-exp4-1/) | 72.3 | [148edc7a76b34e](../../runs/field-190/evidence/148edc7a76b34e.json.gz) | 通过 | 通过 | 触发失败 | 全部门槛通过 |
| [6.3 Medium](../../runs/field-190/submissions/astra63-medium-exp4-1/) | 99.3 | [3c2a5ed61472b5](../../runs/field-190/evidence/3c2a5ed61472b5.json.gz) | 通过 | 通过 | 触发失败 | 全部门槛通过 |
| [6.2 High](../../runs/field-190/submissions/astra62-high-exp4-1/) | 127.8 | [3e36e95896d852](../../runs/field-190/evidence/3e36e95896d852.json.gz) | 通过 | 通过 | 触发失败 | 全部门槛通过 |
| [6.3 High](../../runs/field-190/submissions/astra63-high-exp4-1/) | 182.8 | [35ae22243c1b12](../../runs/field-190/evidence/35ae22243c1b12.json.gz) | 通过 | 通过 | 触发失败 | 全部门槛通过 |

## 如何复核

先读 [发题配置](../../runs/field-190/inputs.json) 和 [六题校准](../../runs/field-190/controls/)，再看 [匿名原判](../../runs/field-190/anonymous.json)。原判执行 180 次容器内测试，含移植观察。所有测试均使用合成数据。开发与验收分离，重复验收不增加独立开发样本数。证据仅包含脱敏事件、代码和运行输出，不含模型完整对话。
