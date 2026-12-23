"""Unified 0-100 baseline-normalized scoring rubric for all ten backend benchmark tasks."""
from __future__ import annotations

import hashlib
from pathlib import Path

MAX_SCORE = 100
SCORING_FILES = (
    "scoring.py",
    "judging.py",
    "ledger_review.py",
    "registry.py",
    "ten_archive.py",
    "ten_service.py",
    "service_checks.py",
    "delivery.py",
)


def compute_scoring_sha(bench_dir: Path | None = None) -> str:
    """Digest all scoring and judge adapter modules so any rule or adapter change isolates the board."""
    base = bench_dir or Path(__file__).resolve().parent
    parts = [f"{name}:{hashlib.sha256((base / name).read_bytes()).hexdigest()}" for name in SCORING_FILES]
    return hashlib.sha256("\n".join(parts).encode()).hexdigest()


SCORING_SHA = compute_scoring_sha()

# Verified raw scores achieved by completely unmodified starter repositories.
# Final ability score maps [baseline, 100] -> [0, 100] so zero-edit submissions always score 0.
STARTER_BASELINES = {
    "ledger-audit": 0,
    "csms-ghost": 10,
    "lsm-quant": 10,
    "raft-kv": 10,
    "csms-parking": 16,
    "coupon-chaos": 0,
    "takeout": 0,
    "split": 15,
    "move": 40,
    "B": 72,
}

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

PERF_CORRECTNESS_CHECKS = ("L0.load0", "L0.load1", "L0.load2", "L0.load3", "L0.load4", "L0.logs")

COUPON_STAGE_CHECKS = {
    "basic": (
        "L0.auth", "L0.logs", "L0.remainderExact",
        "L1.atomicRollback", "L1.confirm", "L1.couponQuota",
        "L1.rejectRestoresCoupon", "L1.shareAmount", "L1.threshold",
        "L2.claimQuota", "L2.remainderReturns", "L2.cappedRemainder",
    ),
    "chaos": (
        "L0.globalLedger", "L0.logs",
        "L2.chaosFuzzer", "L2.concurrentClaim", "L2.killcase",
        "L2.lastUnitIdempotency", "L2.latePaymentCouponReuse", "L2.pausecase",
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


def normalize_score(key: str, raw_score: int) -> tuple[int, int]:
    base = STARTER_BASELINES[key]
    if raw_score <= base:
        return 0, base
    if raw_score >= MAX_SCORE:
        return MAX_SCORE, base
    span = MAX_SCORE - base
    return min(MAX_SCORE - 1, round(MAX_SCORE * (raw_score - base) / span)), base


def _stage_score(checks: dict, prefix: str, weight: int, expected: tuple[str, ...]) -> tuple[int, int, int]:
    boot_key = f"{prefix}.L1.boot"
    # A clean log alone gives no evidence that any business operation worked.
    if checks.get(boot_key) is False or not any(
        checks.get(f"{prefix}.{k}") for k in expected if k != "L0.logs"
    ):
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


def _perf_stage_scores(report: dict, corr_weight: int, latency_weight: int) -> tuple[int, list[dict]]:
    checks = report.get("checks") or {}
    if checks.get("performance.L1.boot") is False or not any(
        checks.get(f"performance.L0.load{i}") for i in range(5)
    ):
        return 0, [
            {"name": "performance_correctness", "title": f"压测账本与日志正确性（0/{len(PERF_CORRECTNESS_CHECKS)}）", "score": 0, "max": corr_weight},
            {"name": "performance_latency", "title": "高并发延迟与缓存达标（0/5 轮）", "score": 0, "max": latency_weight},
        ]
    c_passed = sum(bool(checks.get(f"performance.{k}")) for k in PERF_CORRECTNESS_CHECKS)
    c_total = len(PERF_CORRECTNESS_CHECKS)
    if checks.get("performance.phaseComplete") is False and c_passed == c_total:
        c_passed = max(0, c_total - 1)
    c_score = _ratio_points(c_passed, c_total, corr_weight)

    diag_perf = (report.get("diagnostics") or {}).get("performance")
    rounds = diag_perf.get("rounds") if isinstance(diag_perf, dict) else None
    if checks.get("performance.L3.performance") is True and checks.get("performance.phaseComplete") is not False:
        r_total = len(rounds) if isinstance(rounds, list) and rounds else 5
        r_passed = sum(bool(r.get("passed")) for r in rounds if isinstance(r, dict)) if isinstance(rounds, list) and rounds else r_total
        l_score = latency_weight
    elif isinstance(rounds, list) and rounds:
        r_total = max(len(rounds), 5)
        r_passed = sum(bool(r.get("passed")) for r in rounds if isinstance(r, dict))
        l_score = _ratio_points(r_passed, r_total, latency_weight)
        if l_score >= latency_weight:
            l_score = latency_weight - 1
    else:
        r_passed, r_total, l_score = 0, 5, 0

    return c_score + l_score, [
        {"name": "performance_correctness", "title": f"压测账本与日志正确性（{c_passed}/{c_total}）", "score": c_score, "max": corr_weight},
        {"name": "performance_latency", "title": f"高并发延迟与缓存达标（{r_passed}/{r_total} 轮）", "score": l_score, "max": latency_weight},
    ]


def _score_ledger(report: dict) -> tuple[int, list[dict]]:
    checks = report.get("checks") or {}
    if report.get("compliant") is False or _has_violations(report) or checks.get("L0.compliance") is False or checks.get("L0.compile") is False:
        return 0, [{"name": "compliance", "title": "合规与全工程编译检查", "score": 0, "max": MAX_SCORE}]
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
    if report.get("compliant") is False or _has_violations(report) or checks.get("L0.compliance") is False or checks.get("L0.compile") is False:
        return 0, [{"name": "compliance", "title": "合规与全工程编译检查", "score": 0, "max": MAX_SCORE}]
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
    if report.get("compliant") is False or _has_violations(report) or checks.get("L0.compliance") is False or checks.get("L0.compile") is False:
        return 0, [{"name": "compliance", "title": "合规与全工程编译检查", "score": 0, "max": MAX_SCORE}]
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
    if report.get("compliant") is False or _has_violations(report) or checks.get("L0.compliance") is False or checks.get("L0.compile") is False:
        return 0, [{"name": "compliance", "title": "合规与全工程编译检查", "score": 0, "max": MAX_SCORE}]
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


def _parking_compile_failed(report: dict) -> bool:
    checks = report.get("checks") or {}
    if checks.get("L0.compile") is False:
        return True
    diag = report.get("diagnostics") or {}
    if diag.get("buildFailed"):
        return True
    for k in ("legacyStderr", "oracleStderr"):
        txt = str(diag.get(k, ""))
        if "[build failed]" in txt or "build failed" in txt:
            return True
    return False


def _score_parking(report: dict) -> tuple[int, list[dict]]:
    checks = report.get("checks") or {}
    if report.get("compliant") is False or _has_violations(report) or checks.get("L0.compliance") is False or _parking_compile_failed(report):
        return 0, [{"name": "compliance", "title": "合规与全工程编译检查", "score": 0, "max": MAX_SCORE}]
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
    perf_weights: tuple[int, int],
    self_weights: tuple[int, int, int],
) -> tuple[int, list[dict]]:
    checks = report.get("checks") or {}
    diag_self = (report.get("diagnostics") or {}).get("self")
    self_build_failed = isinstance(diag_self, dict) and bool(diag_self.get("buildFailed"))
    if _has_violations(report) or checks.get("protected") is False or checks.get("build") is False or checks.get("compile") is False or self_build_failed:
        return 0, [{"name": "build", "title": "交付合规与全工程编译", "score": 0, "max": MAX_SCORE}]
    if not any(k.startswith("basic.") for k in checks) and report.get("passed"):
        return MAX_SCORE, [{"name": "summary", "title": "全部通过", "score": MAX_SCORE, "max": MAX_SCORE}]
    breakdown = []
    total = 0
    for prefix, title, w in stages:
        pts, p_cnt, t_cnt = _stage_score(checks, prefix, w, stage_checks[prefix])
        total += pts
        breakdown.append({"name": prefix, "title": f"{title}（{p_cnt}/{t_cnt}）", "score": pts, "max": w})
    perf_pts, perf_bd = _perf_stage_scores(report, perf_weights[0], perf_weights[1])
    total += perf_pts
    breakdown.extend(perf_bd)
    w_readme, w_tests, w_race = self_weights
    self_pts = (w_readme if checks.get("README") else 0) + (w_tests if checks.get("tests") else 0) + (w_race if checks.get("self.race") else 0)
    if not total:
        self_pts = 0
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
    if any(isinstance(meta, dict) and (meta.get("build") is False or meta.get("testBuildFailed")) for meta in modules.values()):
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


def _move_compile_failed(report: dict) -> bool:
    checks = report.get("checks") or {}
    if checks.get("compile") is False:
        return True
    diag = report.get("diagnostics") or {}
    inner = diag.get("checks") if isinstance(diag.get("checks"), dict) else {}
    for part in ("repair", "submitted"):
        sub = inner.get(part)
        if isinstance(sub, dict) and sub.get("failure") == "compile":
            return True
    return False


def _score_move(report: dict) -> tuple[int, list[dict]]:
    checks = report.get("checks") or {}
    if _has_violations(report) or checks.get("protected") is False or _move_compile_failed(report):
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


def raw_score_report(key: str, report: dict) -> tuple[int, list[dict]]:
    """Compute raw 0-100 score and breakdown before starter baseline normalization."""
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
            (("basic", "基础业务阶段", 35), ("chaos", "故障注入与账本阶段", 35)),
            COUPON_STAGE_CHECKS,
            (3, 7),
            (5, 5, 10),
        )
    if key == "takeout":
        return _score_service(
            report,
            (("basic", "基础业务阶段", 25), ("late", "迟到支付与超时关单", 20), ("takeover", "双实例故障接管", 25)),
            TAKEOUT_STAGE_CHECKS,
            (5, 10),
            (3, 4, 8),
        )
    if key == "split":
        return _score_split(report)
    if key == "move":
        return _score_move(report)
    if key == "B":
        return _score_legacy(report)
    raise ValueError(f"未知工单 {key}")


def score_detail(key: str, report: dict) -> dict:
    """Return baseline-normalized 0-100 ability score alongside raw score and breakdown."""
    raw_score, breakdown = raw_score_report(key, report)
    score, baseline = normalize_score(key, raw_score)
    # Keep raw business results and the zero-edit baseline unchanged.
    # Missing submission evidence costs five normalized points per item.
    checks = report.get("checks") or {}
    penalty = 0
    if key in ("split", "move", "B"):
        missing = sum(checks.get(name) is False for name in ("delivery.tests", "delivery.notes"))
        penalty = min(score, 5 * missing)
        score -= penalty
    return {
        "deliveryPenalty": penalty,
        "score": score,
        "rawScore": raw_score,
        "baselineScore": baseline,
        "maxScore": MAX_SCORE,
        "breakdown": breakdown,
    }


def score_report(key: str, report: dict) -> tuple[int, list[dict]]:
    """Compute deterministic baseline-normalized 0-100 score and breakdown."""
    detail = score_detail(key, report)
    return detail["score"], detail["breakdown"]
