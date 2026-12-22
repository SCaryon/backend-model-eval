# v1.1.0 勘误 · 同一份代码换判定后发生了什么

本页复核 [d9b7eea 的 19 份原始交付](../effort-101/comparison.csv)。原报告、代码、耗时和当时的成绩原样保留。[v1.2.0 重新开发的 19 档](README.md)另表记录。以下复核没有请求模型再次作答。

## 重建服务会重置旧计数器

[旧评分器](https://github.com/SCaryon/backend-model-eval/blob/v1.1.0/compat/probe.go.txt)在服务实例里统计扣款次数。若测试重建了服务，同一订单的两次扣款都会被当作第一次。模拟钱包看到相同的键，测试即使检查了重复扣款也无法发现问题。

[新版](../../archive/compat/probe.go.txt)按模拟钱包与订单记录重试。对同一钱包、同一订单的重复调用改键，另用始终一致的改名验证测试是否依赖键名。旧版有 18 份带测试的提交。先对新旧行为做 216 次对照，再加记实际触发次数等观测，运行 540 次。第一轮有一份对照不稳定，17 份可配对，换键检出从 9 份变为 15 份。第二轮 18 份正常对照和稳定改名均通过。

以下六份在原计数方式下均未检出换键，修正后各三次指向同一失败断言。其余七种缺陷的得分没有改变。

| 原交付 | 原检出 | 复核检出 | 三次共同断言 |
| --- | ---: | ---: | --- |
| GPT-6.2 Astra Max | 7/8 | 8/8 | [第 335 行](../../runs/matrix-101/astra62-max/service_test.go.txt#L335) |
| GPT-6.2 Astra Ultra | 4/8 | 5/8 | [第 154 行](../../runs/matrix-101/astra62-ultra/service_test.go.txt#L154) |
| GPT-6.3 Astra High | 7/8 | 8/8 | [第 230 行](../../runs/matrix-101/astra63-high/service_test.go.txt#L230) |
| GPT-6.3 Astra XHigh | 6/8 | 7/8 | [第 274 行](../../runs/matrix-101/astra63-xhigh/service_test.go.txt#L274) |
| GPT-6.3 Astra Max | 7/8 | 8/8 | [第 325 行](../../runs/matrix-101/astra63-max/service_test.go.txt#L325) |
| GPT-6.3 Astra Ultra | 7/8 | 8/8 | [第 324 行](../../runs/matrix-101/astra63-ultra/service_test.go.txt#L324) |

## 支付未决时允许继续等待

[旧题面](../../runs/matrix-101/task/TASK.md)允许结果未知时在 500 毫秒内返回 202，每次客户请求至多调用一次扣款。[旧断言](../../archive/stage1/verify.mjs#L88)额外要求立即重试必须成功、扣款接口总计调用两次。Gemini 4 Carbon Low 在两种超时下复用仍在处理的调用，原始成绩为 26/28。

[独立延后重试](../effort-101/retry.csv)中，扣款前超时和扣款后回执丢失两种场景均为 202 → 202 → 200。首次请求开始约 1.4 秒后重试成功，均仅有一次有效扣款和一次履约。该组合符合延后重试条件。新版把这个时间点和成功要求同时写入题面，并逐次核验调用、账本和订单。

## 原报告筛选示例的变化

沿用旧版筛选条件，通知恢复不超过 60 秒，暂停调用次数不限。当时允许不交测试。

| 业务全过后的要求 | 已发布 | 仅修正自测 | 再采用延后重试 | 三种口径下最快的原交付 |
| --- | ---: | ---: | ---: | --- |
| 不限检出数 | 18 | 18 | 19 | GPT-6.2 Astra Low · 50.6 秒，未附测试 |
| 至少检出 7 项 | 13 | 14 | 15 | GPT-6.3 Astra Medium · 94.5 秒 |
| 检出 8 项 | 5 | 9 | 9 | Gemini 4 Neon Medium · 274.2 秒 |

[完整包](https://github.com/SCaryon/backend-model-eval/releases/tag/v1.2.0)中的 `runs/review-101` 包含以上两组原始观测。解压后可执行 `node --disable-warning=ExperimentalWarning compat/review-101.mjs`，逐项核对 756 个独立执行编号、镜像与源码摘要、断言、两项支付补测及上述筛选结果。
