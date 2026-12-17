# 换机续传的补充复核

## 为什么要另外复核

首轮第 26 份提交 `neon-high-migrate-3` 的测试在独立正确对照上连续失败。三个失败位置来自同一类情况。旧版续传记录的 URL Base64 字符序列里出现了 CR 或 LF，新版记录里出现了 LF。原始移植中每轮都出现这三条失败消息。原工程的七个测试和候选自己的测试都通过，最初预先固定的业务验收也通过。

[交接约定](../tasks/migrate/docs/exchange.md)规定两代记录均使用无填充 URL Base64，格式错误时应返回 ErrCursor。解码后的 JSON 字段间允许空白。独立修复原先仅调用 RawURLEncoding.Strict().DecodeString，它会忽略编码文本里的 CR 和 LF。这份测试因此发现了参考实现的遗漏。

## 保留哪些结果

- 原输入、校准、开发记录、试跑结果和扩量决定均保留。受影响的正常对照记为无效。整套八项都排除在原检出分母之外，不能记成零分。原来的扩量程序不读取本目录。
- 在全部计划开发和常规验收结束后，单独记录本次方案与原始证据摘要。只给参考实现的副本添加 CR、LF 检查。对原候选不做任何修改，不重发开发请求。
- 先在原参考副本、修正副本和带计数器的修正副本上核对。要求原参考在两代记录中的 CR、LF 四项确定失败，修正版通过，并且手写测试仍可稳定发现八种回退。
- 逐一复核同题原来的十二份提交，每份保留原验收，再追加一组记录。分别检查两代记录的正常输入、在编码层单独夹入 CR 和 LF、允许有合法空白的 JSON 文本。每轮更换工作区和接续位置。观察程序及 Go 环境沿用原设置。另把每份新增测试重新放到修正后的参考副本和原八种回退上。
- 补充结果是事后诊断。补充的四个负例不计入原交付、不计入八种回退的分子或分母，也不会重新选择扩量题。此轮没有检验其他字段的所有可能写法。

## 怎样核对

```bash
bash workshop/local.sh inspect neon-high-migrate-3 control 1
bash workshop/local.sh inspect follow-original encoding-003 1
bash workshop/local.sh inspect follow-corrected encoding-003 1
bash workshop/local.sh inspect follow-neon-high-migrate-3 control 1
```

完整 ZIP 支持以上命令。源码仓库保留[方案](../../runs/workshop-160/supplement-plan.json)、[复核结果](../../runs/workshop-160/supplement.json)和[逐份对照表](../../reports/workshop-160/supplement.csv)。同一份候选复核编号在原编号前加 `follow-`。原始记录的三轮归档哈希保留在方案里。
