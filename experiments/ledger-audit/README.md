# 深水区题包 #4 · 三方异步清结算与跨切批日终资金对账核查引擎（`ledger-audit`）

针对模型在“无现成裁判锚点时做全称边界推演（$\forall$）”的薄弱环节设计：候选模型不再编写被测业务 CRUD，而是直接编写生产级**资金对账核查器（业务裁判）**，在混杂**跨切批未来流水、网关重复投递、5 类合法在途容忍窗口（`MaxInFlightMs`）、多商品行两级剩余池分摊与多次按件部分退货 FIFO 尾差、阶梯四舍五入技术服务费退还**的三方导出快照上，同时做到**健康噪音账本 100% 零误报**与**1 分钱 / 1 毫秒级隐蔽坏账 100% 精准检出**。

## 静态 AST 反作弊与 `Golden × Mutant` 双阶段四档评分（`grade.py`）

1. **静态工作区与 AST 审计**：根据 [BOUNDS.md](files/BOUNDS.md) 校验只读受保护文件、源码路径边界（仅允许 `internal/...`）、纯计算标准库白名单（禁 `os`/`net`/`syscall`/`unsafe`/`reflect`/`runtime` 等）、禁 `func init()` 与可变包级全局变量（支持 `errors.New` / `fmt.Errorf` 导入别名识别哨兵错误）。
2. **Stage A · `L0` 零误报底线与并发不可变性（开启 `-race`，未过直接 `Tier 0`）**：
   - **60 批（3,200+ 笔订单）高噪音合法线上账本**：覆盖切批水位 `±1ms` 跨界流水、多倍重复回调、5 类贴线在途延迟、极端单价两级分摊、`0 元实付 + 平台补贴` 退货、`100% 商户券` 零基数退货、并发逆序 `DEBIT` 落账及 `RefundFailed` 后重提退款，要求 **False Positive = 0**；
   - **16 协程并发共享快照调用**：要求零数据竞争且严禁原地排序或修改输入 `Snapshot` 切片。
3. **Stage B · 递进坏账检出与 8 万单日终洪峰阶梯（关闭 `-race`，`GOMAXPROCS=1`，链接期注入双 128-bit 私有 Nonce）**：
   - **Tier 1（青铜）**：100% 检出 16 组基础单点事故（孤儿资金、幂等键篡改冲突、无支付虚假已付、超退件数、实收/清分直接差额、野退款/野扣回）；
   - **Tier 2（白银）**：穿透跨订单 `±1` 分钱对称平账伪装、两级剩余池分摊尾差、FIFO 单件游标、零实付补贴追回遗漏、累计部分退货手续费 `.5` 四舍五入漂移及失败退款单资金泄露（16 组）；
   - **Tier 3（黄金）**：穿透 `MaxInFlightMs` vs `MaxInFlightMs + 1ms` 姊妹单毫秒级超期边界、唯一扣款冲正后未撤清分、同笔扣款双重冲正、冲正/退款时序倒挂及非法退款单不推进游标等深水区对抗场景（18 组）；
   - **Tier 4（王者）**：通过单批 **80,000 笔订单 + 320,000+ 条乱序流水**（内藏 24 笔各类型坏账）的日终洪峰压测，要求耗时 **`<= 0.90s`** 且单批累计堆分配量 **`batchAlloc <= 256 MiB`**（`MemStats.TotalAlloc` 增量，零 GC 采样抖动；若在洪峰批次偷工减料算错结果则吊销全部档位判 `Tier 0`）。

## 本地组装、变异回归校准与评分命令

```sh
python3 experiments/ledger-audit/assemble.py
python3 -m unittest -v experiments/ledger-audit/test_harness.py
python3 experiments/ledger-audit/grade.py /path/to/candidate --out report.json
```
