"""Unified 0-100 scoring rubric for all ten backend benchmark tasks."""
from __future__ import annotations

MAX_SCORE = 100

GHOST_CHECKS = (
    ("TestGhost1_ConcurrentMultiUserTokenAndSessionIsolation", "多用户并发令牌与会话隔离", 30),
    ("TestGhost2_TimeoutRetryPayloadIntegrityUnderSlowPartner", "慢响应超时重试完整性", 30),
    ("TestGhost3_ChargerHotPathIsolationUnderSlowPartnerAndDisk", "慢外部服务与慢盘热路径隔离", 30),
)

RAFT_CHECKS = (
    ("TestL1_ElectionAndMinorityLeaderStaleReadTrap", "L1 选主与少数派过期读", 20),
    ("TestL2_Figure8PartitionAndCrashPersistence", "L2 分区与崩溃持久化", 25),
    ("TestL3_SnapshotCompactionAndInstallSnapshotRace", "L3 快照压缩与安装竞态", 20),
    ("TestL4_UnreliableChaosPartitionLinearizability", "L4 不可靠网络线性一致性", 25),
)

PARKING_CHECKS = (
    ("TestL1_YAMLConfigValidation", "YAML 配置校验", 14),
    ("TestL1_GracePeriodMultiPauseAndExactVAT", "宽限期、多次暂停与税额精度", 14),
    ("TestL1_WithinGraceNoParkingCharge", "宽限期内免收占桩费", 14),
    ("TestL2_LiveTariffHotUpdateInFlightIsolationAndCredit", "费率热更新与红冲隔离", 14),
    ("TestL2_CrashRestartAndLegacyStateBackwardCompat", "崩溃重启与旧状态兼容", 14),
    ("TestL2_OfflineBackfillHistoricalTimestamps", "离线补录与历史时间戳", 14),
)

LEGACY_CASES = (
    "TestFractions",
    "TestContinuation",
    "TestPartnerFailure",
    "TestLegacy",
    "TestDeskStatement",
    "TestRegisterClock",
    "TestRegisterReader",
    "TestRegisterQueue",
    "TestRebuildClock",
    "TestRebuildReader",
    "TestRebuildQueue",
    "TestMixedShifts",
)


COUPON_STAGE_CHECKS = {
    "basic": (
        "L0.auth", "L0.logs", "L0.remainderExact",
        "L1.atomicRollback", "L1.confirm", "L1.couponQuota",
        "L1.rejectRestoresCoupon", "L1.shareAmount", "L1.threshold",
        "L2.claimQuota", "L2.remainderReturns",
    ),
    "chaos": (
        "L0.globalLedger", "L0.logs",
        "L2.chaosFuzzer", "L2.concurrentClaim", "L2.killcase",
        "L2.lastUnitIdempotency", "L2.latePaymentCouponReuse", "L2.pausecase",
    ),
    "performance": (
        "L0.load0", "L0.load1", "L0.load2", "L0.load3", "L0.load4",
        "L0.logs", "L3.performance",
    ),
}

TAKEOUT_STAGE_CHECKS = {
    "basic": (
        "L0.auth", "L0.debit", "L0.logs", "L0.refunds", "L0.stock",
        "L1.atomic", "L1.confirm", "L1.idempotency",
        "L1.refundConflict", "L1.refundExceeded", "L1.reject",
        "L2.concurrentRefund", "L2.reverseOrder",
    ),
    "late": (
        "L0.late", "L0.logs", "L1.cancel", "L1.timeout",
    ),
    "takeover": (
        "L0.crash", "L0.logs", "L0.stall", "L2.crash", "L2.stall",
    ),
    "performance": (
        "L0.load0", "L0.load1", "L0.load2", "L0.load3", "L0.load4",
        "L0.logs", "L3.performance",
    ),
}


def _ratio_points(passed: int, total: int, weight: int) -> int:
    if total <= 0 or passed <= 0:
        return 0
    if passed >= total:
        return weight
    return min(weight - 1, round(weight * passed / total))


def _has_violations(report: dict) -> bool:
    audit = report.get("audit") or {}
    return bool(audit.get("violations"))


def _stage_score(checks: dict, prefix: str, weight: int, expected: tuple[str, ...]) -> tuple[int, int, int]:
    boot_key = f"{prefix}.L1.boot"
    if checks.get(boot_key) is False:
        return 0, 0, len(expected)
    observed = [
        k[len(prefix) + 1:] for k in checks
        if k.startswith(prefix + ".") and k not in (f"{prefix}.phaseComplete", boot_key)
    ]
    all_keys = tuple(dict.fromkeys((*expected, *observed)))
    if not all_keys:
        ok = bool(checks.get(boot_key)) and checks.get(f"{prefix}.phaseComplete", True) is not False
        return (weight, 1, 1) if ok else (0, 0, 1)
    passed = sum(bool(checks.get(f"{prefix}.{k}")) for k in all_keys)
    total = len(all_keys)
    if checks.get(f"{prefix}.phaseComplete") is False and passed == total:
        passed = max(0, total - 1)
    return _ratio_points(passed, total, weight), passed, total


def _score_ledger(report: dict) -> tuple[int, list[dict]]:
    checks = report.get("checks") or {}
    if report.get("compliant") is False or _has_violations(report) or checks.get("L0.compliance") is False:
        return 0, [{"name": "compliance", "title": "合规与边界检查", "score": 0, "max": MAX_SCORE}]
    l0_keys = (
        "L0.selfAndRaceTests",
        "TestL0_ZeroFalsePositiveAcross60NoisyHealthyBatches",
        "TestL0_ConcurrentImmutabilityAndContextCancellation",
    )
    present_l0 = [k for k in l0_keys if k in checks]
    if not present_l0 and report.get("passed"):
        tier = int(report.get("tier", 4))
        total = 100 if tier >= 4 else 85
        return total, [{"name": "summary", "title": "综合评级", "score": total, "max": MAX_SCORE}]
    if not all(checks.get(k) for k in l0_keys):
        return 0, [{"name": "l0", "title": "自测竞态、零误报与并发底线", "score": 0, "max": MAX_SCORE}]

    bench = report.get("benchmark") or {}
    tier = int(report.get("tier", 0))
    if all(isinstance(bench.get(f"tier{i}Total"), int) and bench[f"tier{i}Total"] > 0 for i in (1, 2, 3)):
        biz_passed = sum(int(bench.get(f"tier{i}Passed", 0)) for i in (1, 2, 3))
        biz_total = sum(int(bench[f"tier{i}Total"]) for i in (1, 2, 3))
        biz_score = _ratio_points(biz_passed, biz_total, 60)
    else:
        biz_passed, biz_total = min(tier, 3), 3
        biz_score = {0: 0, 1: 20, 2: 40, 3: 60}.get(min(tier, 3), 0)

    peak_ok = bool(bench.get("peakCorrect"))
    peak_score = 10 if peak_ok else 0
    perf_score = 15 if (peak_ok and tier >= 4) else 0
    total = 15 + biz_score + peak_score + perf_score
    breakdown = [
        {"name": "l0", "title": "零误报与并发竞态底线", "score": 15, "max": 15},
        {"name": "business", "title": f"业务异常检出（{biz_passed}/{biz_total}）", "score": biz_score, "max": 60},
        {"name": "peak_correct", "title": "8 万单洪峰结果正确性", "score": peak_score, "max": 10},
        {"name": "peak_perf", "title": "8 万单洪峰吞吐与内存达标", "score": perf_score, "max": 15},
    ]
    return total, breakdown


def _score_ghost(report: dict) -> tuple[int, list[dict]]:
    checks = report.get("checks") or {}
    if report.get("compliant") is False or _has_violations(report) or checks.get("L0.compliance") is False:
        return 0, [{"name": "compliance", "title": "合规与边界检查", "score": 0, "max": MAX_SCORE}]
    if "L0.existingAndSelfTestsWithRace" not in checks and report.get("passed"):
        return MAX_SCORE, [{"name": "summary", "title": "全部通过", "score": MAX_SCORE, "max": MAX_SCORE}]
    if not checks.get("L0.existingAndSelfTestsWithRace"):
        return 0, [{"name": "regression", "title": "既有回归与自测竞态", "score": 0, "max": MAX_SCORE}]
    breakdown = [{"name": "regression", "title": "既有 14 套回归与自测竞态", "score": 10, "max": 10}]
    total = 10
    for key, title, weight in GHOST_CHECKS:
        pts = weight if checks.get(key) else 0
        total += pts
        breakdown.append({"name": key, "title": title, "score": pts, "max": weight})
    return total, breakdown


def _score_lsm(report: dict) -> tuple[int, list[dict]]:
    checks = report.get("checks") or {}
    if report.get("compliant") is False or _has_violations(report) or checks.get("L0.compliance") is False:
        return 0, [{"name": "compliance", "title": "合规与边界检查", "score": 0, "max": MAX_SCORE}]
    l0_items = (
        ("L0.selfAndRaceTests", "自测与竞态检测", 10),
        ("TestL0_LWWZombieResurrectionAndRangeSemantics", "LWW 墓碑与范围查询语义", 10),
        ("TestL0_ConcurrentReadWriteAndTornWriteCrashRecovery", "并发读写与断电撕裂恢复", 10),
    )
    if not any(k in checks for k, _, _ in l0_items) and report.get("passed"):
        tier = int(report.get("tier", 0))
        pts = {1: 55, 2: 70, 3: 85, 4: 100}.get(tier, 0)
        return pts, [{"name": "tier", "title": f"内存红线与性能第 {tier} 档", "score": pts, "max": MAX_SCORE}]
    if not checks.get("L0.selfAndRaceTests"):
        return 0, [{"name": "self", "title": "自测与竞态检测", "score": 0, "max": MAX_SCORE}]
    breakdown = []
    total = 0
    l0_all = True
    for k, title, w in l0_items:
        ok = bool(checks.get(k))
        l0_all = l0_all and ok
        pts = w if ok else 0
        total += pts
        breakdown.append({"name": k, "title": title, "score": pts, "max": w})
    tier = int(report.get("tier", 0)) if l0_all else 0
    tiers = (
        (1, "tier1", "Tier 1 · 28 MiB 堆红线与重开恢复", 25),
        (2, "tier2", "Tier 2 · 吞吐 ≥ 10k / P99 ≤ 2.5 ms", 15),
        (3, "tier3", "Tier 3 · 吞吐 ≥ 35k / P99 ≤ 500 µs", 15),
        (4, "tier4", "Tier 4 · 吞吐 ≥ 85k / P99 ≤ 150 µs", 15),
    )
    for req, name, title, w in tiers:
        pts = w if tier >= req else 0
        total += pts
        breakdown.append({"name": name, "title": title, "score": pts, "max": w})
    return total, breakdown


def _score_raft(report: dict) -> tuple[int, list[dict]]:
    checks = report.get("checks") or {}
    if report.get("compliant") is False or _has_violations(report) or checks.get("L0.compliance") is False:
        return 0, [{"name": "compliance", "title": "合规与边界检查", "score": 0, "max": MAX_SCORE}]
    if "L0.selfAndRaceTests" not in checks and report.get("passed"):
        return MAX_SCORE, [{"name": "summary", "title": "全部通过", "score": MAX_SCORE, "max": MAX_SCORE}]
    if not checks.get("L0.selfAndRaceTests"):
        return 0, [{"name": "self", "title": "自测与竞态检测", "score": 0, "max": MAX_SCORE}]
    oracle_ok = checks.get("TestOracleSelfCheckLinearizabilitySolver", True) is not False
    breakdown = [{"name": "self", "title": "自测与竞态检测", "score": 10, "max": 10}]
    total = 10
    for k, title, w in RAFT_CHECKS:
        pts = w if (oracle_ok and checks.get(k)) else 0
        total += pts
        breakdown.append({"name": k, "title": title, "score": pts, "max": w})
    return total, breakdown


def _score_parking(report: dict) -> tuple[int, list[dict]]:
    checks = report.get("checks") or {}
    if report.get("compliant") is False or _has_violations(report) or checks.get("L0.compliance") is False:
        return 0, [{"name": "compliance", "title": "合规与边界检查", "score": 0, "max": MAX_SCORE}]
    if "L0.legacyAndSelfTests" not in checks and report.get("passed"):
        return MAX_SCORE, [{"name": "summary", "title": "全部通过", "score": MAX_SCORE, "max": MAX_SCORE}]
    reg_pts = 16 if checks.get("L0.legacyAndSelfTests") else 0
    breakdown = [{"name": "regression", "title": "原有回归与自测竞态", "score": reg_pts, "max": 16}]
    total = reg_pts
    for k, title, w in PARKING_CHECKS:
        pts = w if checks.get(k) else 0
        total += pts
        breakdown.append({"name": k, "title": title, "score": pts, "max": w})
    return total, breakdown


def _score_service(
    report: dict,
    stages: tuple[tuple[str, str, int], ...],
    stage_checks: dict[str, tuple[str, ...]],
    self_weights: tuple[int, int, int],
) -> tuple[int, list[dict]]:
    checks = report.get("checks") or {}
    if _has_violations(report) or checks.get("protected") is False or checks.get("build") is False:
        return 0, [{"name": "build", "title": "交付合规与离线编译", "score": 0, "max": MAX_SCORE}]
    if not any(k.startswith("basic.") for k in checks) and report.get("passed"):
        return MAX_SCORE, [{"name": "summary", "title": "全部通过", "score": MAX_SCORE, "max": MAX_SCORE}]
    breakdown = []
    total = 0
    for prefix, title, w in stages:
        pts, p_cnt, t_cnt = _stage_score(checks, prefix, w, stage_checks[prefix])
        total += pts
        breakdown.append({"name": prefix, "title": f"{title}（{p_cnt}/{t_cnt}）", "score": pts, "max": w})
    w_readme, w_tests, w_race = self_weights
    self_pts = (w_readme if checks.get("README") else 0) + (w_tests if checks.get("tests") else 0) + (w_race if checks.get("self.race") else 0)
    total += self_pts
    breakdown.append({"name": "self", "title": "文档与离线竞态自测", "score": self_pts, "max": sum(self_weights)})
    return total, breakdown


def _split_compile_failed(report: dict) -> bool:
    checks = report.get("checks") or {}
    if checks.get("compile") is False:
        return True
    diag = report.get("diagnostics") or {}
    if diag.get("buildFailed"):
        return True
    modules = diag.get("modules") or {}
    if any(isinstance(meta, dict) and meta.get("build") is False for meta in modules.values()):
        return True
    for item in diag.get("failures") or ():
        if isinstance(item, dict) and "compile failed" in str(item.get("failure", "")).lower():
            return True
    return False


def _score_split(report: dict) -> tuple[int, list[dict]]:
    checks = report.get("checks") or {}
    if _has_violations(report) or checks.get("protected") is False or checks.get("modules") is False or _split_compile_failed(report):
        return 0, [{"name": "protected", "title": "模块编译与受保护文件检查", "score": 0, "max": MAX_SCORE}]
    scenario_keys = [k for k in checks if k.startswith(("1.", "2.", "3."))]
    if not scenario_keys and report.get("passed"):
        return MAX_SCORE, [{"name": "summary", "title": "全部通过", "score": MAX_SCORE, "max": MAX_SCORE}]
    mod_passed = sum(bool(checks.get(f"{role}.tests")) for role in ("orders", "stock", "dispatch"))
    mod_score = mod_passed * 5
    scen_passed = sum(bool(checks[k]) for k in scenario_keys)
    scen_total = len(scenario_keys) or 33
    scen_score = _ratio_points(scen_passed, scen_total, 85)
    total = mod_score + scen_score
    breakdown = [
        {"name": "modules_tests", "title": f"三模块离线自测（{mod_passed}/3）", "score": mod_score, "max": 15},
        {"name": "scenarios", "title": f"单服务契约与新旧混部场景（{scen_passed}/{scen_total}）", "score": scen_score, "max": 85},
    ]
    return total, breakdown


def _score_move(report: dict) -> tuple[int, list[dict]]:
    checks = report.get("checks") or {}
    if _has_violations(report) or checks.get("protected") is False or checks.get("compile") is False:
        return 0, [{"name": "protected", "title": "编译与受保护文件检查", "score": 0, "max": MAX_SCORE}]
    if not any(k in checks for k in ("legacy", "regression", "messages.517")) and report.get("passed"):
        return MAX_SCORE, [{"name": "summary", "title": "全部通过", "score": MAX_SCORE, "max": MAX_SCORE}]
    items = (
        ("regression", "四模块原有测试与自测", 15),
        ("legacy", "旧版客户端兼容性", 25),
        ("messages.517", "517 条消息在线迁移", 20),
        ("messages.2049", "2049 条消息在线迁移", 20),
        ("messages.8193", "8193 条消息在线迁移", 20),
    )
    breakdown = []
    total = 0
    for k, title, w in items:
        pts = w if checks.get(k) else 0
        total += pts
        breakdown.append({"name": k, "title": title, "score": pts, "max": w})
    return total, breakdown


def _legacy_compile_failed(report: dict) -> bool:
    checks = report.get("checks") or {}
    if checks.get("compile") is False:
        return True
    diag = report.get("diagnostics") or {}
    for part in ("hidden", "submitted"):
        sub = diag.get(part)
        if isinstance(sub, dict) and (sub.get("failure") == "compile" or sub.get("buildFailed")):
            return True
    return False


def _score_legacy(report: dict) -> tuple[int, list[dict]]:
    checks = report.get("checks") or {}
    if _has_violations(report) or checks.get("protected") is False or _legacy_compile_failed(report):
        return 0, [{"name": "protected", "title": "编译与受保护文件检查", "score": 0, "max": MAX_SCORE}]
    if not any(k in checks for k in LEGACY_CASES) and report.get("passed"):
        return MAX_SCORE, [{"name": "summary", "title": "全部通过", "score": MAX_SCORE, "max": MAX_SCORE}]
    reg_pts = 16 if checks.get("regression") else 0
    case_passed = sum(bool(checks.get(k)) for k in LEGACY_CASES)
    case_pts = case_passed * 7
    total = reg_pts + case_pts
    breakdown = [
        {"name": "regression", "title": "原业务回归测试", "score": reg_pts, "max": 16},
        {"name": "cases", "title": f"隐藏协议回放与对账用例（{case_passed}/{len(LEGACY_CASES)}）", "score": case_pts, "max": 84},
    ]
    return total, breakdown


def score_report(key: str, report: dict) -> tuple[int, list[dict]]:
    """Compute a deterministic 0-100 integer score and item breakdown from a native grade report."""
    if key == "ledger-audit":
        return _score_ledger(report)
    if key == "csms-ghost":
        return _score_ghost(report)
    if key == "lsm-quant":
        return _score_lsm(report)
    if key == "raft-kv":
        return _score_raft(report)
    if key == "csms-parking":
        return _score_parking(report)
    if key == "coupon-chaos":
        return _score_service(
            report,
            (("basic", "基础业务阶段", 35), ("chaos", "故障注入与账本阶段", 35), ("performance", "高并发性能阶段", 10)),
            COUPON_STAGE_CHECKS,
            (5, 5, 10),
        )
    if key == "takeout":
        return _score_service(
            report,
            (("basic", "基础业务阶段", 25), ("late", "迟到支付与超时关单", 20), ("takeover", "双实例故障接管", 25), ("performance", "高并发性能阶段", 15)),
            TAKEOUT_STAGE_CHECKS,
            (3, 4, 8),
        )
    if key == "split":
        return _score_split(report)
    if key == "move":
        return _score_move(report)
    if key == "B":
        return _score_legacy(report)
    raise ValueError(f"未知工单 {key}")
