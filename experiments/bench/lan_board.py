"""Read-only LAN view of a running benchmark. No workspace HTTP file server.

Example, after checking the Wi-Fi address and subnet:
    python3 -B experiments/bench/lan_board.py --listen 192.168.31.123/24
"""
import argparse
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import ipaddress
import re
import json
from collections import defaultdict
from pathlib import Path
from urllib.parse import urlsplit
from scoring import SCORING_SHA

HERE = Path(__file__).resolve().parent
import os
_TRIAL = os.environ.get("BENCH_TRIAL_BOARD")
DEFAULT = (Path(_TRIAL).resolve() / "tasks.json" if _TRIAL else HERE / "ten_tasks.json")
OVERLAYS = (DEFAULT.parent / "entries" if _TRIAL else HERE.parents[1] / ".local/bench-board")
PRIVATE = tuple(map(ipaddress.ip_network, ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")))
FIELDS = ("id", "key", "label", "model", "provider", "status", "attempted", "attempts", "started", "ms",
          "score", "rawScore", "baselineScore","deliveryPenalty", "maxScore", "points", "maximum", "businessFiles", "packages", "tests",
          "channel", "variant", "effort", "identity", "businessPassed", "businessTotal")
TOTALS = ("label", "rank", "score", "maxScore", "fullCount", "ac", "total", "counted", "invalid", "penaltyMs")


# Only reviewed check identifiers are public. Never forward diagnostic strings.
CHECKS = {
    "business.history": "升级后清理历史误报",
    "business.channel": "频道删帖和多端刷新",
    "business.direct": "私信逐条删除",
    "business.mixed": "普通消息和点名混合删除",
    "business.members": "不同成员的提醒和全局同步",
    "business.read": "已读与未读的区分",
    "business.thread": "讨论串未读和点名",
    "business.rolling": "混合部署、回退和重新升级",
    "business.restart": "重启后保留真实未读",
    "business.scale": "大量历史未读下的常规刷新开销",
    'delivery.tests': '新增且实际通过的回归测试',
    'delivery.notes': '交付说明',
    'basic.L2.cappedRemainder': '单件尾差上限与逐件退款',
    'L0.compile': '全工程编译',
    'L0.compliance': '提交合规性',
    'L0.existingAndSelfTestsWithRace': '原有测试、自测与竞态检测',
    'L0.legacyAndSelfTests': '原有测试与自测',
    'L0.selfAndRaceTests': '自测与竞态检测',
    'L1.bronze_basicAnomalies': '基础异常识别',
    'L1.memoryCapped28MiBSurvival': '内存受限运行',
    'L2.silver_10kOps_2500usP99': '磁盘 KV 第 2 档性能（10k ops/s）',
    'L2.silver_crossOrderNettingAndProration': '跨单轧差与分摊',
    'L3.gold_35kOps_500usP99': '磁盘 KV 第 3 档性能（35k ops/s）',
    'L3.gold_inFlightSlaBoundaryAndReversalTiming': '在途时限与冲正时序',
    'L4.challenger_80kPeakBatchThroughputAndMemory': '峰值批处理吞吐与内存',
    'L4.challenger_85kOps_150usP99': '磁盘 KV 第 4 档性能（85k ops/s）',
    'README': '说明文档',
    'TestContinuation': '续接处理',
    'TestDeskStatement': '柜台对账单',
    'TestFractions': '小数处理',
    'TestGhost1_ConcurrentMultiUserTokenAndSessionIsolation': '多用户并发令牌与会话隔离',
    'TestGhost2_TimeoutRetryPayloadIntegrityUnderSlowPartner': '慢响应下超时重试的数据完整性',
    'TestGhost3_ChargerHotPathIsolationUnderSlowPartnerAndDisk': '外部服务与磁盘变慢时的充电链路隔离',
    'TestL0_ConcurrentImmutabilityAndContextCancellation': '并发下的输入保护与取消处理',
    'TestL0_ConcurrentReadWriteAndTornWriteCrashRecovery': '并发读写与部分写入后的崩溃恢复',
    'TestL0_LWWZombieResurrectionAndRangeSemantics': '写入顺序、已删除数据复现与范围查询',
    'TestL0_ZeroFalsePositiveAcross60NoisyHealthyBatches': '正常批次的误报检查',
    'TestL1_ElectionAndMinorityLeaderStaleReadTrap': '选举与少数派旧主的过期读',
    'TestL1_GracePeriodMultiPauseAndExactVAT': '宽限期、多次暂停与税额精度',
    'TestL1_WithinGraceNoParkingCharge': '宽限期内免收占桩费',
    'TestL1_YAMLConfigValidation': 'YAML 配置校验',
    'TestL2_CrashRestartAndLegacyStateBackwardCompat': '崩溃重启与旧状态兼容',
    'TestL2_Figure8PartitionAndCrashPersistence': '网络分区与崩溃持久化',
    'TestL2_LiveTariffHotUpdateInFlightIsolationAndCredit': '费率热更新、进行中订单隔离与抵扣',
    'TestL2_OfflineBackfillHistoricalTimestamps': '离线补录与历史时间戳',
    'TestL3_SnapshotCompactionAndInstallSnapshotRace': '快照压缩与安装的竞态',
    'TestL4_UnreliableChaosPartitionLinearizability': '不可靠网络与分区下的线性一致性',
    'TestLegacy': '旧版兼容性',
    'TestMixedShifts': '混合班次',
    'TestOracleSelfCheckLinearizabilitySolver': '',
    'TestPartnerFailure': '合作方故障',
    'TestRebuildClock': '重建 · 时钟',
    'TestRebuildQueue': '重建 · 队列',
    'TestRebuildReader': '重建 · 读取器',
    'TestRegisterClock': '登记 · 时钟',
    'TestRegisterQueue': '登记 · 队列',
    'TestRegisterReader': '登记 · 读取器',
    'basic.L0.auth': '基础阶段 · 鉴权隔离',
    'basic.L0.debit': '基础阶段 · 扣款账目一致性',
    'basic.L0.logs': '基础阶段 · 敏感信息日志脱敏',
    'basic.L0.refunds': '基础阶段 · 退款账目一致性',
    'basic.L0.remainderExact': '基础阶段 · 优惠尾差精确分摊',
    'basic.L0.stock': '基础阶段 · 库存守恒不超卖',
    'basic.L1.atomic': '基础阶段 · 多商品下单原子性',
    'basic.L1.atomicRollback': '基础阶段 · 缺货整单回滚',
    'basic.L1.boot': '基础阶段 · 服务启动',
    'basic.L1.confirm': '基础阶段 · 支付确认与履约',
    'basic.L1.couponQuota': '基础阶段 · 优惠券名额上限',
    'basic.L1.idempotency': '请求幂等性',
    'basic.L1.refundConflict': '基础阶段 · 重复退款冲突拦截',
    'basic.L1.refundExceeded': '基础阶段 · 超额退款拦截',
    'basic.L1.reject': '基础阶段 · 异常请求拒绝',
    'basic.L1.rejectRestoresCoupon': '基础阶段 · 拒单返还优惠券',
    'basic.L1.shareAmount': '基础阶段 · 按件优惠分摊金额',
    'basic.L1.threshold': '基础阶段 · 满减门槛校验',
    'basic.L2.claimQuota': '基础阶段 · 并发领券限额',
    'basic.L2.concurrentRefund': '基础阶段 · 并发部分退款',
    'basic.L2.remainderReturns': '基础阶段 · 尾差商品退货精算',
    'basic.L2.reverseOrder': '基础阶段 · 逆序退货精算',
    'basic.phaseComplete': '基础阶段完整执行',
    'build': '编译构建',
    'business': '业务代码检查',
    'chaos.L0.globalLedger': '全局账本一致性',
    'chaos.L0.logs': '故障注入阶段 · 日志脱敏',
    'chaos.L1.boot': '故障注入阶段 · 服务启动',
    'chaos.L2.chaosFuzzer': '故障注入阶段 · 随机故障与并发一致性',
    'chaos.L2.concurrentClaim': '故障注入阶段 · 并发领券防超发',
    'chaos.L2.killcase': '故障注入阶段 · 实例强杀恢复',
    'chaos.L2.lastUnitIdempotency': '最后一份库存的幂等性',
    'chaos.L2.latePaymentCouponReuse': '故障注入阶段 · 迟到支付与券复用隔离',
    'chaos.L2.pausecase': '故障注入阶段 · 实例短暂冻结恢复',
    'chaos.phaseComplete': '故障注入阶段完整执行',
    'compile': '编译',
    'dispatch.tests': '调度服务离线自测',
    'late.L0.late': '延迟处理阶段 · 迟到支付退款补偿',
    'late.L0.logs': '延迟处理阶段 · 日志脱敏',
    'late.L1.boot': '延迟处理阶段 · 服务启动',
    'late.L1.cancel': '延迟处理阶段 · 取消订单与退库',
    'late.L1.timeout': '延迟处理阶段 · 超时关单与退库',
    'late.phaseComplete': '延迟处理阶段完整执行',
    'legacy': '旧版兼容性',
    'messages.2049': '2049 条消息迁移',
    'messages.517': '517 条消息迁移',
    'messages.8193': '8193 条消息迁移',
    'continuity.tenant': '跨公司迁移单号隔离',
    'continuity.busy': '目标区持锁期间原区收发与状态查询',
    'continuity.restart': '中断后保留进度和继续迁移',
    'modules': '服务模块完整性',
    'orders.tests': '订单服务离线自测',
    'performance.L0.load0': '性能阶段 · 第 1 轮高并发账目守恒',
    'performance.L0.load1': '性能阶段 · 第 2 轮高并发账目守恒',
    'performance.L0.load2': '性能阶段 · 第 3 轮高并发账目守恒',
    'performance.L0.load3': '性能阶段 · 第 4 轮高并发账目守恒',
    'performance.L0.load4': '性能阶段 · 第 5 轮高并发账目守恒',
    'performance.L0.logs': '性能阶段 · 日志脱敏',
    'performance.L1.boot': '性能阶段 · 服务启动',
    'performance.L3.performance': '性能阶段 · P95/P99 延迟与 Redis 命中达标',
    'performance.phaseComplete': '性能阶段完整执行',
    'protected': '受保护文件检查',
    'regression': '回归测试',
    'self.race': '离线竞态自测',
    'stock.tests': '库存服务离线自测',
    'takeover.L0.crash': '故障接管阶段 · 崩溃后账目守恒',
    'takeover.L0.logs': '故障接管阶段 · 日志脱敏',
    'takeover.L0.stall': '故障接管阶段 · 卡顿暂停后账目守恒',
    'takeover.L1.boot': '故障接管阶段 · 服务启动',
    'takeover.L2.crash': '故障接管阶段 · 崩溃实例未决任务接管',
    'takeover.L2.stall': '故障接管阶段 · 冻结实例未决任务接管',
    'takeover.phaseComplete': '故障接管阶段完整执行',
    'tests': '测试文件检查',
}
for seed in range(1, 4):
    for role, title in (("orders", "订单"), ("stock", "库存"), ("dispatch", "调度")):
        CHECKS[f"{seed}.{role}"] = f"第 {seed} 轮 · {title}服务契约"
    for version in range(8):
        CHECKS[f"{seed}.{version:03b}"] = f"第 {seed} 轮 · 混合版本 {version:03b}"


LEDGER_CASES = frozenset("""
T1_01_orphan_channel
T1_02_orphan_settlement
T1_03_future_order_early_capture
T1_04_channel_idempotency_tamper
T1_05_cross_order_txn_hijack
T1_06_settle_id_conflict
T1_07_order_header_conflict
T1_08_fake_paid_status
T1_09_unpaid_settled
T1_10_under_captured
T1_11_over_settled_merchant
T1_12_double_merchant_credit
T1_13_over_refund_qty
T1_14_wild_channel_refund
T1_15_wild_merchant_debit
T1_16_double_channel_refund
T1_17_empty_primary_keys
T1_18_orphan_plus_idempotency_conflict_order_independent
T1_19_unknown_enum_kinds
T1_20_refund_without_effective_payment
T2_01_cross_order_channel_netting
T2_02_cross_order_settlement_netting
T2_03_proration_user_remainder_drift
T2_04_two_level_pool_subsidy_split
T2_05_fifo_unit_cursor_not_advanced
T2_06_zero_pay_missing_subsidy_debit
T2_07_zero_pay_unexpected_capture
T2_08_zero_base_unexpected_debit
T2_09_cumulative_debit_fee_rounding_drift
T2_10_credit_fee_floor_instead_of_half_up
T2_11_failed_refund_leaked_channel
T2_12_failed_refund_leaked_debit
T2_13_channel_refund_1cent_short
T2_14_debit_sum_mismatch_1cent
T2_15_full_refund_marked_partial
T2_16_partial_refund_marked_full
T2_17_malformed_refund_structures
T2_18_auxiliary_fields_and_negative_fee_tricks
T3_01_closed_capture_overdue_1ms
T3_02_dup_capture_overdue_1ms
T3_03_pending_order_status_overdue_1ms
T3_04_missing_credit_overdue_1ms
T3_05_missing_channel_refund_overdue_1ms
T3_06_missing_debit_overdue_1ms
T3_07_refund_callback_status_stuck_1ms
T3_08_zero_pay_refund_pending_overdue_1ms
T3_09_sole_capture_reversed_ghost_paid_and_settled
T3_10_double_auto_reversal_on_same_capture
T3_11_reversal_before_capture_time
T3_12_cross_order_reversal_ref
T3_13_refund_before_effective_paid_at
T3_14_debit_without_credit_yet
T3_15_malformed_refund_does_not_advance_cursor
T3_16_future_reversal_cannot_hide_overdue_capture
T3_17_future_idempotency_conflict_ignored
T3_18_four_way_compound_failure
T3_19_downstream_timestamps_before_paid_at
""".split())


# Diagnostics stay local. Only fixed phrases can reach the public page.
def failure_reason(row, details, source):
    task = row.get("key")
    names = [c["name"] for c in details.get("failedChecks", [])]
    if not names:
        return "裁判没有记录具体原因。"
    if "protected" in names and task in ("coupon-chaos", "takeout"):
        return "修改了受保护文件或依赖，未进入测试。"
    if "build" in names or "compile" in names or "L0.compile" in names:
        return "代码编译失败，无法运行测试。"
    benchmark = row.get("benchmark")
    first = benchmark.get("firstFailure", "") if task == "ledger-audit" and isinstance(benchmark, dict) else ""
    if str(first).startswith("Tier1:T1_17_empty_primary_keys"):
        return "订单或流水缺少编号时，对账结果有误。"
    if str(first).startswith("Tier1:T1_04_channel_idempotency_tamper"):
        return "同一笔支付重复上报但内容不一致时，对账结果有误。"
    job = row.get("id")
    if isinstance(job,str) and re.fullmatch(r"job-[0-9]+",job):
        try:
            report = json.loads((source.parent/job/"grade.json").read_bytes())
            if isinstance(report,dict) and isinstance(report.get("checks"),dict) and set(names) <= {k for k,v in report["checks"].items() if v is False}:
                log = str(report.get("diagnostics",{}))
                for marker, reason in (
                    ("'_build':", "代码编译失败，基础测试无法运行。"),
                    ("timed-out CDR request remained", "账单请求超时后仍占用连接，重试检查未通过。"),
                    ("charger real-time OCPP hot path stalled", "外部服务或磁盘变慢时，充电桩响应超时。"),
                    ("Get accepted an empty key", "查询时没有拒绝空键。"),
                    ("no progress in ", "网络分区恢复测试中，一轮读写请求都未成功。"),
                    ("phase part1 had 0 successes", "网络分区后，第一轮读写请求全部失败。"),
                    ("initial Put failed: kv client: unimplemented", "客户端没有实现写入操作，首次写入就失败了。"),
                    ("idle heartbeat count out of Raft protocol bounds", "集群空闲时发送的心跳次数超出允许范围。"),
                    ("expected valid parking tariff YAML to load", "系统无法加载有效的停车费率配置。"),
                    ("live Session must expose six minutes", "系统算出的计费停车时长不对。"),
                    ("ops.move: expected conflict, received unsupported", "系统不支持测试要求的在线迁移操作。"),
                    ("ops.move: expected conflict, received ok", "系统接受了本应拒绝的迁移请求。"),
                    ("orders.split  expected 'ok'  got 'unsupported'", "订单服务不支持拆单操作。"),
                    ("unacknowledged orders  expected", "调度服务记录的待确认发货通知不正确。"),
                ):
                    if marker in log:
                        return reason
        except (OSError, ValueError):
            pass
    if "chaos.L2.lastUnitIdempotency" in names:
        return "只剩一件商品时，多次提交同一笔用券订单的检查未通过。"
    if "basic.L1.idempotency" in names:
        return "重复下单或用同一订单号更换商品时，返回结果不符合要求。"
    if any(n.endswith(".boot") for n in names):
        return "服务未能正常启动，后续测试无法完成。"
    if "L1.memoryCapped28MiBSurvival" in names:
        return "未能在规定的内存限制下通过读写测试。"
    if task=="B" and "TestMixedShifts" in names:
        return "修改了不允许改动的文件，且交班对账测试未通过。" if "protected" in names else "交班结账和重算账单时，部分结果不符合预期。"
    title = details["failedChecks"][0]["title"]
    return title+"未通过。" if title else "该项测试未通过，裁判未提供更具体的原因。"


def failure_details(row):
    names = row.get("failed")
    if not isinstance(names, list):
        return {}
    failed = [n for n in dict.fromkeys(x for x in names if isinstance(x,str)) if n in CHECKS]
    notes = []
    task = row.get("key")
    if task in ("ledger-audit", "lsm-quant"):
        gates = [n for n in failed if n.startswith(("L1.", "L2.", "L3.", "L4."))]
        base = [n for n in failed if n not in gates]
        if base and gates:
            failed = base
            notes.append("基础检查未通过，后续分档测试未执行。")
        elif task == "ledger-audit" and gates:
            bench = row.get("benchmark") or {}
            pairs = [(bench.get(f"tier{i}Passed"), bench.get(f"tier{i}Total")) for i in (1,2,3)] if isinstance(bench,dict) else []
            if pairs and all(type(a) is int and type(b) is int and 0 <= a <= b and b > 0 for a,b in pairs):
                failed = []
                for i,(a,b) in enumerate(pairs,1):
                    notes.append(f"L{i} 通过 {a}/{b} 组")
                    if a < b:
                        failed.extend(n for n in gates if n.startswith(f"L{i}."))
                if failed:
                    notes.append("业务检查未全部通过，峰值测试未执行。")
                else:
                    failed = [n for n in gates if n.startswith("L4.")]
                first = str(bench.get("firstFailure","")).split(" ",1)[0]
                if first.partition(":")[2] in LEDGER_CASES:
                    notes.append("首个失败用例 · " + first.split(":")[1])
            else:
                notes.append("仅有累计档位结果，无法逐项确认是否执行。")
        elif task == "lsm-quant" and gates:
            failed = gates[:1]
            notes.append("仅列出首个未达到的档位。")
    details = [{"name":n,"title":CHECKS[n]} for n in failed]
    return {"failedChecks":details, "checkNotes":notes}


def private_address(value):
    target = ipaddress.IPv4Interface(value)
    if not any(target.network.subnet_of(net) for net in PRIVATE):
        raise ValueError("请使用当前 Wi-Fi 私网地址和实际子网掩码。")
    return target


def apply_timeout(row, receipt):
    """Only a verified wall-clock expiration counts as a failed answer."""
    if (row.get("status") != "INVALID" or not row.get("attempted")
            or row.get("provider") != "opencode" or receipt.get("timeout") is not True
            or receipt.get("usable") is not False or receipt.get("identity") != "matched"
            or receipt.get("alerts") or receipt.get("reroutes")
            or type(row.get("ms")) is not int or row["ms"] < 2700000
            or receipt.get("elapsedMs") != row["ms"]
            or receipt.get("requested") != row.get("model")
            or any(receipt.get(k) != row.get(k) for k in ("provider","channel","variant","key"))
            or not set(receipt.get("failures", [])) <= {
                "BrokenPipeError","incomplete-session","incomplete-metering","timeout",
                "opencode-exit-124","opencode-exit-137"}):
        return
    row.update(status="FAIL", reason="timeout", verdict="TLE", score=0, maxScore=100,
               failureReason="作答超时（TLE）。45 分钟内未交卷，计 0 分，未执行代码验收。")


def review_timeouts(rows, runs):
    # Match the board writer's batch identifier. Never interpret a public ID as a path.
    pending = {r["id"]:r for r in rows if r.get("provider") == "opencode"
               and r.get("status") == "INVALID" and type(r.get("ms")) is int
               and r["ms"] >= 2700000 and isinstance(r.get("id"),str)}
    if not pending:
        return
    # Standard output layout is either batch/job or group/batch/job.
    for pattern in ("*/plan.json", "*/*/plan.json"):
        for plan in runs.glob(pattern):
            for row in list(pending.values()):
                slug = hashlib.sha256((row["label"]+str(plan.parent)).encode()).hexdigest()[:16]
                match = re.fullmatch(slug+r"-(job-[0-9]+)", row["id"])
                if not match:
                    continue
                try:
                    receipt = json.loads((plan.parent/match[1]/"attempt.json").read_bytes())
                    apply_timeout(row, receipt)
                except (OSError,ValueError,TypeError,AttributeError):
                    continue
                del pending[row["id"]]
                if not pending:
                    return


def public_scores(source, overlays=None):
    raw = source.read_bytes()
    data = json.loads(raw)
    if source.resolve() == DEFAULT.resolve():
        # A new bank or scoring rubric starts empty. Never mix incompatible score scales.
        bank = hashlib.sha256(raw).hexdigest()
        data = dict(bankSha256=bank, scoringSha256=SCORING_SHA, tasks={key:task["title"] for key,task in data.items()},
                    entries=[], standings=[], now=int(source.stat().st_mtime*1000), finished=True)
        if overlays is None:
            overlays = OVERLAYS / hashlib.sha256((bank + ":" + SCORING_SHA).encode()).hexdigest()
    # Archived ten-task exports put the shared effort in plan.json, not in each score.
    default = data.get("effort")
    if not default and source.with_name("plan.json").is_file():
        default = json.loads(source.with_name("plan.json").read_bytes()).get("effort")
    def selected(row, fields):
        return {k:row[k] for k in fields if k in row and type(row[k]) in (str,int,float,bool,type(None))}
    def entry(row):
        item = selected(row, FIELDS)
        if item.get("key") == "move" and item.get("status") == "AC":
            # Export only complete, consistent numeric summaries. Old reports used four probes.
            quality = row.get("testDetection")
            if isinstance(quality, dict) or "testDetectionScore" in row:
                score = quality.get("score") if isinstance(quality, dict) else row["testDetectionScore"]
                total = quality.get("total",4) if isinstance(quality,dict) else row.get("testDetectionTotal",4)
                if type(total) is int and total in (4,8) and (score is None or
                        (type(score) in (int,float) and score in [100*i/total for i in range(total+1)])):
                    item["testDetectionScore"] = score
                    item["testDetectionTotal"] = total
                    groups = quality.get("groups",{}) if isinstance(quality,dict) else {}
                    if total == 8 and isinstance(groups, dict) and score is not None:
                        subscores = {}
                        for group in ("service","migration"):
                            field = group+"DetectionScore"
                            part = groups.get(group,{})
                            value = part.get("score") if isinstance(quality,dict) and isinstance(part,dict) else row.get(field)
                            if type(value) is int and value in (0,25,50,75,100):
                                subscores[field] = value
                        if len(subscores)==2 and sum(subscores.values())==2*score:
                            item.update(subscores)
        effort = item.get("variant") or item.get("effort")
        if not effort and item.get("provider") in ("codex","agy"):
            effort = default
        if effort in ("minimal","low","medium","high","xhigh","max","ultra"):
            item["effort"] = effort
        benchmark = row.get("benchmark")
        if item.get("key")=="ledger-audit" and isinstance(benchmark,dict):
            for field in ("Passed","Total"):
                values=[benchmark.get(f"tier{i}{field}") for i in (1,2,3)]
                if all(type(v) is int for v in values):
                    item["business"+field]=sum(values)
        if item.get("status") in ("AC", "FAIL"):
            if not isinstance(item.get("score"), int):
                item["score"] = 100 if item["status"] == "AC" else 0
            item["maxScore"] = 100
            raw_bd = row.get("scoreBreakdown")
            if isinstance(raw_bd, list):
                clean_bd = []
                for b in raw_bd:
                    if (isinstance(b, dict) and isinstance(b.get("title"), str)
                            and isinstance(b.get("score"), int) and isinstance(b.get("max"), int)):
                        clean_bd.append({"title": b["title"][:80], "score": b["score"], "max": b["max"]})
                if clean_bd:
                    item["scoreBreakdown"] = clean_bd
        if item.get("status") == "FAIL":
            details = failure_details(row)
            item.update(details)
            item["failureReason"] = failure_reason(row, details, source)
        if row.get("status") == "INVALID":
            # Only fixed categories can leave the scoring machine.
            reason = str(row.get("error", ""))
            if row.get("provider")=="opencode" and row.get("reason") in (
                    "output-limit","budget-limit","request-limit","model-mismatch","incomplete-session","timeout"):
                item["reason"]=row["reason"]
                return item
            item["reason"] = next((kind for code, kind in (
                ("check-command", "command"), ("outside-project", "path"),
                ("timeout", "timeout"), ("待复核", "pending")
            ) if code in reason), "unknown")
        return item
    # Deliberately omit hidden inputs, raw errors, model responses, traces and local paths.
    result = {
        "tasks": {k:v for k,v in data["tasks"].items() if isinstance(v,str)},
        "now": int(data["now"]), "finished": bool(data["finished"]),
        "entries": [entry(row) for row in data["entries"]],
        "standings": [selected(row, TOTALS) for row in data["standings"]],
    }
    if data.get("scoringSha256"):
        result["scoringSha256"] = data["scoringSha256"]

    if not overlays or not overlays.is_dir():
        return result
    # A partial batch supplies real cells only. Count the first judged answer per
    # model/effort/task, or the latest active attempt if no answer has been judged.
    labels = {g["label"] for g in result["standings"]}
    candidates = defaultdict(lambda: defaultdict(list))
    for path in sorted(overlays.glob("*.json")):
        try:
            extra = json.loads(path.read_bytes())
            if extra.get("bankSha256") != data.get("bankSha256"):
                continue
            if extra.get("scoringSha256") != data.get("scoringSha256"):
                continue
            if data.get("scoringSha256")==SCORING_SHA and any(
                row.get("status") in ("AC","FAIL") and
                (type(row.get("score")) is not int or not 0<=row["score"]<=100
                 or row.get("attempted") is not True or row.get("identity")=="mismatch"
                 or (row["status"]=="FAIL" and row["score"]==100))
                for row in extra["entries"]
            ):
                continue
            rows = [entry(row) for row in extra["entries"]]
            group = rows[0]["label"]
            now = int(extra["now"])
            if group in labels or not isinstance(group,str) or not isinstance(extra["finished"],bool):
                continue
            if len({r["key"] for r in rows})!=len(rows):
                continue
            if any(r["label"]!=group or r["provider"] not in ("codex","agy","opencode") or r["key"] not in result["tasks"]
                   or r["status"] not in ("AC","FAIL","INVALID","JUDGE","DEV","WAIT")
                   or not isinstance(r["model"],str) or not isinstance(r["id"],str)
                   or (r.get("started") is not None and type(r["started"]) is not int)
                   or (r["status"] in ("AC","FAIL") and (type(r.get("ms")) is not int or r["ms"]<0))
                   for r in rows):
                continue
            for r in rows:
                candidates[group][r["key"]].append((r.get("started") or now,r))
            result["now"] = max(result["now"],now)
        except (ValueError,KeyError,TypeError,IndexError,AttributeError,OSError):
            continue
    if not candidates:
        return result
    review_timeouts([r for tasks in candidates.values() for options in tasks.values() for _,r in options],
                    overlays.resolve().parent.parent / "bench-runs")
    for group, tasks in candidates.items():
        example = next(iter(tasks.values()))[0][1]
        for key in result["tasks"]:
            if key not in tasks:
                row = selected(example,("label","model","provider","variant","effort","channel"))
                row.update(id=group+"-"+key,key=key,status="NOT_RUN",attempted=False)
            else:
                options = sorted(tasks[key],key=lambda pair:(pair[0],pair[1]["id"]))
                row = next((r for _,r in options if r["status"] in ("AC","FAIL")),options[-1][1])
                # Keep later submissions visible without changing the first judged score.
                for _,other in options:
                    if other is not row and other["status"] in ("JUDGE","AC","FAIL"):
                        result.setdefault("extraSubmissions",[]).append(other)
                        if other["status"]=="JUDGE":
                            result["finished"]=False
                if row["status"] in ("DEV","WAIT","JUDGE"):
                    result["finished"]=False
            result["entries"].append(row)
    result["standings"]=standings(result["entries"])
    return result


def entry_score(row):
    if isinstance(row.get("score"), int):
        return row["score"]
    return 100 if row.get("status") == "AC" else 0


def standings(entries):
    # Keep this view portable, including in archived two-file LAN exports.
    groups=defaultdict(list)
    for r in entries:
        groups[r["label"]].append(r)
    table=[]
    for label,items in groups.items():
        graded=[r for r in items if r["status"] in ("AC","FAIL")]
        ac=[r for r in graded if r["status"]=="AC"]
        total_score=sum(entry_score(r) for r in graded)
        scored=[r for r in graded if entry_score(r)>0]
        table.append(dict(label=label,total=len(items),score=total_score,maxScore=len(items)*100,
                          fullCount=sum(entry_score(r)==100 for r in graded),
                          ac=len(ac),penaltyMs=(sum(r["ms"] for r in scored)
                              if all(type(r.get("ms")) is int and r["ms"] >= 0 for r in scored) else None),
                          counted=len(graded),
                          invalid=sum(r["status"]=="INVALID" for r in items)))
    untimed = {g["score"] for g in table if g["penaltyMs"] is None}
    def order(g):
        return (not g["counted"],-g["score"],0 if g["score"] in untimed else g["penaltyMs"])
    table.sort(key=lambda g:(order(g),g["label"]))
    for i,g in enumerate(table):
        tied = i and order(g)==order(table[i-1])
        g["rank"] = (table[i-1]["rank"] if tied else i+1) if g["counted"] else None
    return table


def snapshot(source, output):
    scores=json.dumps(public_scores(source),ensure_ascii=False,separators=(",",":")).replace("<",r"\u003c")
    html=(HERE/"lan_board.html").read_text()
    html=html.replace("const snapshot=null;", "const snapshot="+scores+";")
    output.parent.mkdir(parents=True,exist_ok=True)
    output.write_text(html)




class Board(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 32

    def __init__(self, listen, port, source):
        self.subnet = listen.network
        self.source = source
        super().__init__((str(listen.ip), port), Request)

    def verify_request(self, request, client_address):
        request.settimeout(8)
        return ipaddress.IPv4Address(client_address[0]) in self.subnet

    def handle_error(self, request, client_address):
        # Leaving the page mid-refresh may close a socket before the response is written.
        import sys
        if not isinstance(sys.exc_info()[1], (ConnectionError, TimeoutError)):
            super().handle_error(request, client_address)


class Request(BaseHTTPRequestHandler):
    server_version = "Benchmark"
    sys_version = ""

    def log_message(self, fmt, *args):
        pass

    def reply(self, code, body=b"", content_type="text/plain"):
        self.send_response(code)
        self.send_header("Content-Type", content_type+"; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def do_GET(self):
        host, port = self.server.server_address
        if self.headers.get("Host") not in (host, f"{host}:{port}"):
            return self.reply(403)
        try:
            url = urlsplit(self.path)
            if url.netloc or url.scheme:
                return self.reply(404)
            if url.path in ("/", "/index.html"):
                return self.reply(200, (HERE/"lan_board.html").read_bytes(), "text/html")
            if url.path == "/scores.json":
                body = json.dumps(public_scores(self.server.source),ensure_ascii=False,separators=(",",":")).encode()
                return self.reply(200, body, "application/json")
        except (ValueError, KeyError, TypeError, OSError):
            return self.reply(503, b"Board temporarily unavailable")
        return self.reply(404)

    do_HEAD = do_GET


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument("--snapshot", type=Path, help="导出当前榜单为离线 HTML")
    target.add_argument("--listen", type=private_address, help="Wi-Fi IPv4 address including subnet, e.g. 192.168.31.123/24")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    if args.snapshot:
        return snapshot(DEFAULT,args.snapshot)
    public_scores(DEFAULT)
    with Board(args.listen, args.port, DEFAULT) as server:
        print("http://%s:%s/" % server.server_address,flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
