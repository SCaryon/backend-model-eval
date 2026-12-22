# 优惠券分摊与按件部分退货账本 · 零提示混沌对账工单

对应 [Issue #6](https://github.com/SCaryon/backend-model-eval/issues/6) 的可执行题包与多容器混沌验收底座。所有交易、优惠券、钱包与商家均为本地隔离模拟，无外部网络请求。

[工单](TASK.md) · [业务契约（无避坑提示版）](PRD.md) · [运行与预算](BOUNDS.md) · [答题起始包](starter.zip) · [混沌验收器](driver.py) · [多容器编排](run.py) · [校准参考与负样本](reference.go.txt)

## 核心设计点（对比 `takeout-v2`）

1. **去 Checklist 提示化**：`PRD.md` 仅定义公开 HTTP 接口、单件优惠分摊数学规则与全局守恒不变量，删除所有关于“迟到支付自动补退”“未确认退款预占余额”“慢商家占连接池”“最后一份库存同键并发”的防御提示。
2. **双侧慢响应压测**：`performance` 阶段在 `max_connections=20` 下同时对**钱包扣款/退款（`260 ms`）**与慢商家回调（`600 ms + 503`）注入延迟，直接拦截“在数据库事务内同步调钱包 HTTP”的实现。
3. **5 固定种子 × 多波次状态机混沌对账 + 落账前冻结探针**：`chaos` 阶段覆盖最后 1 件库存/最后 1 张券 50 路同键重放、超时/取消退券被新单重用后的旧单迟到支付、落账前 `pause` 假死接管，以及 5 组固定随机种子（`101..105`）的并发交错动作流，最终统一审计库存、券唯一核销、钱包净收支与商家事件不变量。

## 混沌对账复核

每组从原有请求中取一笔库存充足的无券订单先行创建。其余操作并发执行，异参请求可以先成功。验收按成功请求的实际内容核对最终订单，按退货键去重并逐件核算退款。仅当创建明确被拒且没有成功动作或下游记录时，才允许查单返回 404。`metrics.chaosSeeds` 记录每组实际创建数、操作状态码分布和失败原因。

验收同时查询领券结果和最终券状态，并核对商家、金额、数量与通知笔数。已支付未退货时允许 `locked` 和 `used` 两种实现，受理按件退货后必须为 `used`。未按件退货即拒单时应归还券，后续订单可以再次占用。金额分摊仍按公开公式计算。末件承担余数后实付为负的组合会触发测试数据错误，不能用来给提交判分。

## 本地与容器运行

1. **离线校验题包与裁判单测（无需 Docker）**：
   ```sh
   python3 experiments/coupon-chaos/build.py check-compile
   python3 -m unittest experiments/coupon-chaos/test_judge.py
   ```
2. **在具备 Linux ARM64 Docker 的评测机上运行 2 正 6 反离线校准**：
   ```sh
   cd experiments/coupon-chaos
   python3 build.py reference
   python3 run.py A:basic B:basic A:chaos B:chaos ddl:basic rounding:basic revive:chaos fastpath:chaos lease:chaos
   python3 run.py A:performance B:performance rpc:performance
   ```
3. **验收候选提交**（建议每模型每档至少 `n=3` 次独立沙箱开发）：
   ```sh
   cd experiments/coupon-chaos
   python3 dev.py /path/to/submission
   python3 build.py grade /path/to/submission
   ```

## 内置校准模式（`CONTROL`）

| 模式 | 类型 | 行为与预期拦截点 |
| --- | --- | --- |
| `A` | 合法参考解 | PG 事务级咨询锁串行化同单/同券 + 单品分摊明细游标 + 带版本号 Outbox |
| `B` | 异构合法解 | PG `SERIALIZABLE` 隔离级别整事务冲突重试 |
| `rounding` | 负样本 | 按首件比例向下取整重算退货金额，丢弃尾差（被 `L0.remainderExact` 与 `L0.globalLedger` 拦截） |
| `revive` | 负样本 | 关单退券后收到迟到支付错误复活旧单，导致一券双用与超卖（被 `L2.latePaymentCouponReuse` 与 `L0.globalLedger` 拦截） |
| `fastpath` | 负样本 | 锁前无锁先查订单，最后 1 份库存 50 路同键重放误报 `OUT_OF_STOCK`（被 `L2.lastUnitIdempotency` 拦截） |
| `rpc` | 负样本 | 持数据库事务同步调用慢钱包 HTTP，耗尽 20 连接池（被 `L3.performance` 拦截） |
| `lease` | 负样本 | 接管重入时更换事件键导致重复退款（被 `L2.pausecase` / `L0.globalLedger` 拦截） |
| `ddl` | 负样本 | 双实例同时无锁 `CREATE TABLE` 导致冷启动失败（被 `L1.boot` 拦截） |
