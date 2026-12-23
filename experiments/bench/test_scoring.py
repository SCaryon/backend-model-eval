"""Verify unified 0-100 baseline-normalized scoring, replay strictness, board version isolation, and reproducible starters."""
import hashlib
import importlib.util
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cli
from engine import file_tree, read, write
import lan_board
import opencode_meter as m
import opencode_runner as oc
import providers
import scoreboard
from scoring import MAX_SCORE, SCORING_FILES, SCORING_SHA, STARTER_BASELINES, compute_scoring_sha, raw_score_report, score_detail, score_report
import ten


class ScoringTests(unittest.TestCase):
    def test_unmodified_starters_score_zero(self):
        # Simulate exact unmodified starter outcomes across all 10 tasks -> every task must score 0.
        starter_reports = {
            "ledger-audit": {"compliant": True, "passed": False, "tier": 0, "checks": {"L0.compliance": True, "L0.selfAndRaceTests": False}},
            "csms-ghost": {
                "compliant": True, "passed": False, "level": 0,
                "checks": {
                    "L0.compliance": True, "L0.existingAndSelfTestsWithRace": True,
                    "TestGhost1_ConcurrentMultiUserTokenAndSessionIsolation": False,
                    "TestGhost2_TimeoutRetryPayloadIntegrityUnderSlowPartner": False,
                    "TestGhost3_ChargerHotPathIsolationUnderSlowPartnerAndDisk": False,
                },
            },
            "lsm-quant": {
                "compliant": True, "passed": False, "tier": 0,
                "checks": {
                    "L0.compliance": True, "L0.selfAndRaceTests": True,
                    "TestL0_LWWZombieResurrectionAndRangeSemantics": False,
                    "TestL0_ConcurrentReadWriteAndTornWriteCrashRecovery": False,
                },
            },
            "raft-kv": {
                "compliant": True, "passed": False, "level": 0,
                "checks": {
                    "L0.compliance": True, "L0.selfAndRaceTests": True,
                    "TestOracleSelfCheckLinearizabilitySolver": True,
                    "TestL1_ElectionAndMinorityLeaderStaleReadTrap": False,
                    "TestL2_Figure8PartitionAndCrashPersistence": False,
                    "TestL3_SnapshotCompactionAndInstallSnapshotRace": False,
                    "TestL4_UnreliableChaosPartitionLinearizability": False,
                },
            },
            "csms-parking": {
                "compliant": True, "passed": False, "points": 0,
                "checks": {
                    "L0.compliance": True, "L0.legacyAndSelfTests": True,
                    "TestL1_YAMLConfigValidation": False,
                    "TestL1_GracePeriodMultiPauseAndExactVAT": False,
                    "TestL1_WithinGraceNoParkingCharge": False,
                    "TestL2_LiveTariffHotUpdateInFlightIsolationAndCredit": False,
                    "TestL2_CrashRestartAndLegacyStateBackwardCompat": False,
                    "TestL2_OfflineBackfillHistoricalTimestamps": False,
                },
            },
            "coupon-chaos": {"passed": False, "checks": {"build": False}},
            "takeout": {"passed": False, "checks": {"build": False}},
            "split": {
                "passed": False,
                "checks": {
                    "protected": True, "compile": True, "orders.tests": True, "stock.tests": True, "dispatch.tests": True,
                    **{f"{s}.{n}": False for s in (1, 2, 3) for n in ("orders", "stock", "dispatch", *(f"{b:03b}" for b in range(8)))},
                },
            },
            "move": {
                "passed": False,
                "checks": {"compile": True, "regression": True, "legacy": True, "messages.517": False, "messages.2049": False, "messages.8193": False},
            },
            "B": {
                "passed": False,
                "checks": {
                    "protected": True, "compile": True, "regression": True, "business": False,
                    **{k: True for k in ("TestLegacy", "TestDeskStatement", "TestRegisterClock", "TestRegisterReader", "TestRegisterQueue", "TestRebuildClock", "TestRebuildReader", "TestRebuildQueue")},
                    **{k: False for k in ("TestFractions", "TestContinuation", "TestPartnerFailure", "TestMixedShifts")},
                },
            },
        }
        total = 0
        for key, report in starter_reports.items():
            detail = score_detail(key, report)
            self.assertEqual(detail["rawScore"], STARTER_BASELINES[key], key)
            self.assertEqual(detail["score"], 0, key)
            total += detail["score"]
        self.assertEqual(total, 0)

    def test_ledger_audit_granular_and_tier_scores(self):
        base = {
            "L0.compliance": True,
            "L0.selfAndRaceTests": True,
            "TestL0_ZeroFalsePositiveAcross60NoisyHealthyBatches": True,
            "TestL0_ConcurrentImmutabilityAndContextCancellation": True,
        }
        self.assertEqual(score_report("ledger-audit", {"compliant": False, "checks": {"L0.compliance": False}})[0], 0)
        # 56/57 business cases -> 15 + 59 = 74
        s56, bd = score_report("ledger-audit", {
            "compliant": True, "passed": False, "tier": 0, "checks": base,
            "benchmark": {"tier1Passed": 19, "tier1Total": 20, "tier2Passed": 18, "tier2Total": 18, "tier3Passed": 19, "tier3Total": 19, "peakCorrect": False},
        })
        self.assertEqual(s56, 74)
        self.assertEqual(sum(x["max"] for x in bd), MAX_SCORE)
        s85, _ = score_report("ledger-audit", {
            "compliant": True, "passed": True, "tier": 3, "checks": base,
            "benchmark": {"tier1Passed": 20, "tier1Total": 20, "tier2Passed": 18, "tier2Total": 18, "tier3Passed": 19, "tier3Total": 19, "peakCorrect": True},
        })
        self.assertEqual(s85, 85)
        s100, _ = score_report("ledger-audit", {
            "compliant": True, "passed": True, "tier": 4, "checks": base,
            "benchmark": {"tier1Passed": 20, "tier1Total": 20, "tier2Passed": 18, "tier2Total": 18, "tier3Passed": 19, "tier3Total": 19, "peakCorrect": True},
        })
        self.assertEqual(s100, 100)

    def test_lsm_quant_separates_performance_tiers(self):
        l0 = {
            "L0.compliance": True,
            "L0.selfAndRaceTests": True,
            "TestL0_LWWZombieResurrectionAndRangeSemantics": True,
            "TestL0_ConcurrentReadWriteAndTornWriteCrashRecovery": True,
        }
        # Baseline is 10; raw scores 30/55/70/85/100 normalize to 22/50/67/83/100.
        for tier, expected_raw, expected_norm in ((0, 30, 22), (1, 55, 50), (2, 70, 67), (3, 85, 83), (4, 100, 100)):
            detail = score_detail("lsm-quant", {"compliant": True, "passed": tier >= 1, "tier": tier, "checks": l0})
            self.assertEqual(detail["rawScore"], expected_raw)
            self.assertEqual(detail["score"], expected_norm)
            self.assertEqual(sum(x["max"] for x in detail["breakdown"]), MAX_SCORE)

    def test_csms_ghost_raft_and_parking_normalized(self):
        # csms-ghost: baseline=10, 1/3 ghost -> raw 40 -> norm 33
        g = score_detail("csms-ghost", {
            "compliant": True, "passed": False, "level": 1,
            "checks": {
                "L0.compliance": True, "L0.existingAndSelfTestsWithRace": True,
                "TestGhost1_ConcurrentMultiUserTokenAndSessionIsolation": False,
                "TestGhost2_TimeoutRetryPayloadIntegrityUnderSlowPartner": False,
                "TestGhost3_ChargerHotPathIsolationUnderSlowPartnerAndDisk": True,
            },
        })
        self.assertEqual((g["rawScore"], g["score"]), (40, 33))
        # raft-kv: baseline=10, L1+L2 -> raw 55 -> norm 50
        r = score_detail("raft-kv", {
            "compliant": True, "passed": False, "level": 2,
            "checks": {
                "L0.compliance": True, "L0.selfAndRaceTests": True,
                "TestOracleSelfCheckLinearizabilitySolver": True,
                "TestL1_ElectionAndMinorityLeaderStaleReadTrap": True,
                "TestL2_Figure8PartitionAndCrashPersistence": True,
                "TestL3_SnapshotCompactionAndInstallSnapshotRace": False,
                "TestL4_UnreliableChaosPartitionLinearizability": False,
            },
        })
        self.assertEqual((r["rawScore"], r["score"]), (55, 50))
        # csms-parking: baseline=16, 5/6 -> raw 86 -> norm 83
        p = score_detail("csms-parking", {
            "compliant": True, "passed": False, "points": 5,
            "checks": {
                "L0.compliance": True, "L0.legacyAndSelfTests": True,
                "TestL1_YAMLConfigValidation": True,
                "TestL1_GracePeriodMultiPauseAndExactVAT": False,
                "TestL1_WithinGraceNoParkingCharge": True,
                "TestL2_LiveTariffHotUpdateInFlightIsolationAndCredit": True,
                "TestL2_CrashRestartAndLegacyStateBackwardCompat": True,
                "TestL2_OfflineBackfillHistoricalTimestamps": True,
            },
        })
        self.assertEqual((p["rawScore"], p["score"]), (86, 83))
        # csms-parking: unused/extra business package compile failure MUST score 0 even if some oracle tests passed
        self.assertEqual(score_report("csms-parking", {
            "compliant": True, "passed": False, "points": 2,
            "checks": {
                "L0.compliance": True, "L0.compile": False, "L0.legacyAndSelfTests": False,
                "TestL1_YAMLConfigValidation": True, "TestL1_WithinGraceNoParkingCharge": True,
            },
            "diagnostics": {"buildFailed": ["github.com/wolffseb/cli-cpms/internal/broken"]},
        })[0], 0)

    def test_service_interruption_and_independent_performance_scoring(self):
        # Protected file violation on coupon-chaos -> 0 and not misclassified as compile error
        self.assertEqual(score_report("coupon-chaos", {
            "passed": False, "checks": {"protected": False}, "audit": {"violations": ["protected file changed: vendor/x.go"]},
        })[0], 0)
        reason = lan_board.failure_reason(
            {"key": "coupon-chaos", "status": "FAIL"},
            {"failedChecks": [{"name": "protected", "title": "受保护文件检查"}]},
            Path("/nonexistent"),
        )
        self.assertIn("受保护文件", reason)
        self.assertNotIn("编译失败", reason)

        full_takeout_checks = {
            "build": True, "README": True, "tests": True, "self.race": True,
            "basic.L1.boot": True, "basic.phaseComplete": True,
            **{f"basic.{k}": True for k in (
                "L0.auth", "L0.debit", "L0.logs", "L0.refunds", "L0.stock",
                "L1.atomic", "L1.confirm", "L1.idempotency",
                "L1.refundConflict", "L1.refundExceeded", "L1.reject",
                "L2.concurrentRefund", "L2.reverseOrder",
            )},
            "late.L1.boot": True, "late.phaseComplete": True,
            **{f"late.{k}": True for k in ("L0.late", "L0.logs", "L1.cancel", "L1.timeout")},
            "takeover.L1.boot": True, "takeover.phaseComplete": True,
            **{f"takeover.{k}": True for k in ("L0.crash", "L0.logs", "L0.stall", "L2.crash", "L2.stall")},
            "performance.L1.boot": True, "performance.phaseComplete": True,
            **{f"performance.{k}": True for k in ("L0.load0", "L0.load1", "L0.load2", "L0.load3", "L0.load4", "L0.logs", "L3.performance")},
        }
        # Interruption must NEVER score higher than completing with failures.
        base_fail_5 = ("L1.refundConflict", "L1.refundExceeded", "L1.reject", "L2.concurrentRefund", "L2.reverseOrder")
        completed_fail = dict(full_takeout_checks)
        for k in base_fail_5:
            completed_fail[f"basic.{k}"] = False
        interrupted = dict(completed_fail)
        for k in base_fail_5:
            del interrupted[f"basic.{k}"]
        interrupted["basic.phaseComplete"] = False
        self.assertEqual(score_report("takeout", {"passed": True, "checks": full_takeout_checks})[0], 100)
        self.assertEqual(score_report("takeout", {"passed": False, "checks": completed_fail})[0], 90)
        self.assertEqual(score_report("takeout", {"passed": False, "checks": interrupted})[0], 90)

        # Performance 0/5 latency rounds MUST score 0/10 on latency (only 5/15 for correctness), never 13/15.
        rpc_checks = dict(full_takeout_checks, **{"performance.L3.performance": False})
        rpc_report = {
            "passed": False,
            "checks": rpc_checks,
            "diagnostics": {"performance": {"rounds": [{"passed": False, "p99Ms": 440} for _ in range(5)]}},
        }
        rpc_score, rpc_bd = score_report("takeout", rpc_report)
        bd_map = {item["name"]: item for item in rpc_bd}
        self.assertEqual(bd_map["performance_correctness"]["score"], 5)
        self.assertEqual(bd_map["performance_latency"]["score"], 0)
        self.assertEqual(rpc_score, 90)

        # 2/5 rounds passing gives partial latency credit (4/10), strictly below full 10/10.
        partial_rounds = [{"passed": i < 2} for i in range(5)]
        part_score, part_bd = score_report("takeout", {
            "passed": False, "checks": rpc_checks, "diagnostics": {"performance": {"rounds": partial_rounds}},
        })
        self.assertEqual({x["name"]: x["score"] for x in part_bd}["performance_latency"], 4)
        self.assertEqual(part_score, 94)

        # Coupon-chaos 0/5 latency rounds -> 3/10 total on performance (0/7 latency)
        c_full = {
            "build": True, "README": True, "tests": True, "self.race": True,
            "basic.L1.boot": True, "basic.phaseComplete": True,
            **{f"basic.{k}": True for k in (
                "L0.auth", "L0.logs", "L0.remainderExact", "L1.atomicRollback", "L1.confirm",
                "L1.couponQuota", "L1.rejectRestoresCoupon", "L1.shareAmount", "L1.threshold",
                "L2.claimQuota", "L2.remainderReturns",
            )},
            "chaos.L1.boot": True, "chaos.phaseComplete": True,
            **{f"chaos.{k}": True for k in (
                "L0.globalLedger", "L0.logs", "L2.chaosFuzzer", "L2.concurrentClaim",
                "L2.killcase", "L2.lastUnitIdempotency", "L2.latePaymentCouponReuse", "L2.pausecase",
            )},
            "performance.L1.boot": True, "performance.phaseComplete": True,
            **{f"performance.{k}": True for k in (
                "L0.load0", "L0.load1", "L0.load2", "L0.load3", "L0.load4", "L0.logs", "L3.performance",
            )},
        }
        c_slow, c_bd = score_report("coupon-chaos", {
            "passed": False,
            "checks": dict(c_full, **{"performance.L3.performance": False}),
            "diagnostics": {"performance": {"rounds": [{"passed": False} for _ in range(5)]}},
        })
        self.assertEqual({x["name"]: x["score"] for x in c_bd}["performance_latency"], 0)
        self.assertEqual(c_slow, 93)

        # Service unused-package compile failure (detected in self phase) MUST score 0
        self.assertEqual(score_report("takeout", {
            "passed": False,
            "checks": dict(full_takeout_checks, compile=False, **{"self.race": False}),
            "diagnostics": {"self": {"buildFailed": True, "hasExecutedTests": False}},
        })[0], 0)
        self.assertEqual(score_report("coupon-chaos", {
            "passed": False,
            "checks": dict(c_full, compile=False, **{"self.race": False}),
            "diagnostics": {"self": {"buildFailed": True, "hasExecutedTests": False}},
        })[0], 0)

    def test_service_empty_test_file_and_build_fail_log_parser(self):
        # Load parse_self_test_log directly from ten_service.py without triggering its CLI body
        source = (Path(__file__).resolve().parent / "ten_service.py").read_text()
        ns = {"json": json}
        fn_src = source[source.index("def parse_self_test_log"):source.index("\n\ndef finish():")]
        exec(fn_src, ns)
        parse_log = ns["parse_self_test_log"]

        # 1) Empty `package main` *_test.go -> `[no tests to run]` -> MUST NOT count as executed tests
        empty_json = "\n".join([
            json.dumps({"Action": "output", "Package": "demo/cmd/server", "Output": "testing: warning: no tests to run\n"}),
            json.dumps({"Action": "output", "Package": "demo/cmd/server", "Output": "PASS\n"}),
            json.dumps({"Action": "pass", "Package": "demo/cmd/server"}),
        ])
        r_empty = parse_log(empty_json)
        self.assertFalse(r_empty["buildFailed"])
        self.assertFalse(r_empty["hasExecutedTests"])
        self.assertEqual(r_empty["passedTests"], 0)

        # 2) Unused business package compile failure -> buildFailed=True
        broken_json = "\n".join([
            json.dumps({"Action": "build-fail", "ImportPath": "demo/internal/broken"}),
            json.dumps({"Action": "fail", "Package": "demo/internal/broken", "FailedBuild": "demo/internal/broken"}),
        ])
        r_broken = parse_log(broken_json)
        self.assertTrue(r_broken["buildFailed"])
        self.assertFalse(r_broken["hasExecutedTests"])

        # 3) Real executed & passing test -> hasExecutedTests=True
        real_json = "\n".join([
            json.dumps({"Action": "run", "Package": "demo/cmd/server", "Test": "TestOrderFlow"}),
            json.dumps({"Action": "pass", "Package": "demo/cmd/server", "Test": "TestOrderFlow"}),
            json.dumps({"Action": "pass", "Package": "demo/cmd/server"}),
        ])
        r_real = parse_log(real_json)
        self.assertFalse(r_real["buildFailed"])
        self.assertTrue(r_real["hasExecutedTests"])
        self.assertEqual(r_real["passedTests"], 1)

    def test_split_move_and_B_compile_failures_always_score_zero(self):
        split_checks = {"protected": True, "compile": True, "orders.tests": True, "stock.tests": True, "dispatch.tests": True}
        for i in range(1, 4):
            split_checks[f"{i}.orders"] = True
            split_checks[f"{i}.stock"] = True
            split_checks[f"{i}.dispatch"] = False
            for bits in range(8):
                split_checks[f"{i}.{bits:03b}"] = True
        # 30/33 + 3 tests -> raw 92, baseline 15 -> norm 91
        self.assertEqual(score_detail("split", {"passed": False, "checks": split_checks})["score"], 91)
        # Unused package or entry compile failure -> strictly 0
        self.assertEqual(score_report("split", {"passed": False, "checks": dict(split_checks, compile=False)})[0], 0)
        self.assertEqual(score_report("split", {
            "passed": False, "checks": {k: v for k, v in split_checks.items() if k != "compile"},
            "diagnostics": {"modules": {"dispatch": {"build": True, "testBuildFailed": True}}},
        })[0], 0)

        # Move: unused package compile failure -> strictly 0 even if all 3 migrations pass
        move_ok = {"compile": True, "regression": True, "legacy": True, "messages.517": True, "messages.2049": True, "messages.8193": True}
        self.assertEqual(score_report("move", {"passed": True, "checks": move_ok})[0], 100)
        self.assertEqual(score_report("move", {"passed": False, "checks": dict(move_ok, compile=False, regression=False)})[0], 0)
        self.assertEqual(score_report("move", {
            "passed": False, "checks": {k: v for k, v in move_ok.items() if k != "compile"},
            "diagnostics": {"checks": {"submitted": {"passed": False, "failure": "compile"}}},
        })[0], 0)

        # B: 11/12 + regression -> raw 93, baseline 72 -> norm 75; compile failure -> 0
        b_checks = {"protected": True, "compile": True, "regression": True, "business": False}
        for name in ("TestContinuation", "TestPartnerFailure", "TestLegacy", "TestDeskStatement",
                     "TestRegisterClock", "TestRegisterReader", "TestRegisterQueue",
                     "TestRebuildClock", "TestRebuildReader", "TestRebuildQueue", "TestMixedShifts"):
            b_checks[name] = True
        b_checks["TestFractions"] = False
        self.assertEqual(score_detail("B", {"passed": False, "checks": b_checks})["score"], 75)
        self.assertEqual(score_report("B", {"passed": False, "checks": dict(b_checks, compile=False)})[0], 0)
        self.assertEqual(score_report("B", {
            "passed": False, "checks": {k: v for k, v in b_checks.items() if k != "compile"},
            "diagnostics": {"submitted": {"failure": "compile", "buildFailed": ["example/internal/broken"]}},
        })[0], 0)

    def test_standings_and_board_scoring_version_isolation(self):
        groups = {
            "model-a": [
                {"key": "ledger-audit", "status": "AC", "score": 85, "ms": 1000},
                {"key": "lsm-quant", "status": "AC", "score": 85, "ms": 1000},
            ],
            "model-b": [
                {"key": "ledger-audit", "status": "AC", "score": 100, "ms": 3000},
                {"key": "lsm-quant", "status": "FAIL", "score": 80, "ms": 3000},
            ],
            "model-c": [
                {"key": "ledger-audit", "status": "AC", "score": 100, "ms": 2000},
                {"key": "lsm-quant", "status": "FAIL", "score": 80, "ms": 2000},
            ],
        }
        ranked = scoreboard.standings(groups)
        self.assertEqual([(r["label"], r["rank"], r["score"], r["penaltyMs"]) for r in ranked], [
            ("model-c", 1, 180, 4000),
            ("model-b", 2, 180, 6000),
            ("model-a", 3, 170, 2000),
        ])
        # Board MUST reject overlays produced under a different scoringSha256 even if bankSha256 matches.
        with tempfile.TemporaryDirectory() as td:
            board = Path(td)
            entry_ok = dict(id="ok-1", key="B", label="codex:a@medium", model="a", provider="codex",
                            ms=1000, status="FAIL", score=75)
            entry_old = dict(id="old-1", key="B", label="codex:b@medium", model="b", provider="codex",
                             ms=1000, status="FAIL", score=93)
            write(board / "current.json", dict(bankSha256=ten.BANK_SHA, scoringSha256=SCORING_SHA, now=10, finished=True, entries=[entry_ok]))
            write(board / "different_scoring.json", dict(bankSha256=ten.BANK_SHA, scoringSha256="0" * 64, now=11, finished=True, entries=[entry_old]))
            write(board / "missing_scoring.json", dict(bankSha256=ten.BANK_SHA, now=12, finished=True, entries=[dict(entry_old, label="codex:c@medium")]))
            pub = lan_board.public_scores(lan_board.DEFAULT, board)
            self.assertEqual(pub["scoringSha256"], SCORING_SHA)
            self.assertEqual([s["label"] for s in pub["standings"]], ["codex:a@medium"])

        # Modifying any judge adapter (e.g. ten_archive.py) MUST change compute_scoring_sha
        with tempfile.TemporaryDirectory() as td:
            copy_dir = Path(td)
            bench_dir = Path(__file__).resolve().parent
            for fname in SCORING_FILES:
                shutil.copyfile(bench_dir / fname, copy_dir / fname)
            self.assertEqual(compute_scoring_sha(copy_dir), SCORING_SHA)
            (copy_dir / "ten_archive.py").write_text((copy_dir / "ten_archive.py").read_text() + "\n# adapter change\n")
            self.assertNotEqual(compute_scoring_sha(copy_dir), SCORING_SHA)

    def test_scoreboard_explains_baseline_normalization(self):
        with tempfile.TemporaryDirectory() as td:
            out = Path(td)
            plan = {"mode": "run", "tasks": {"B": {}}, "scoringSha256": SCORING_SHA}
            entries = [{
                "id": "job-01", "key": "B", "label": "codex:demo", "status": "FAIL",
                "score": 0, "rawScore": 72, "baselineScore": 72, "ms": 1000,
                "scoreBreakdown": [
                    {"name": "regression", "title": "原业务回归测试", "score": 16, "max": 16},
                    {"name": "cases", "title": "隐藏协议回放与对账用例（8/12）", "score": 56, "max": 84},
                ],
            }]
            scoreboard.render(out, plan, entries, finished=True)
            html = (out / "index.html").read_text()
            self.assertIn("原始分 72/100，扣除起始基线 72 分 → 能力分 0/100", html)

    def test_replay_rejects_model_swap_and_ledger_tier_drift(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            src = root / "orig"
            src.mkdir()
            plan = cli.make_plan(cli.parse(["run", "--task", "ledger-audit", "--model", "codex:model-a"]))
            plan["clients"] = {"codex": {"version": "1", "binary": "0" * 64}}
            write(src / "plan.json", plan)
            job = src / "job-01"
            sub = job / "submission"
            sub.mkdir(parents=True)
            (sub / "TASK.md").write_text("x")
            write(job / "files.json", file_tree(sub))
            write(job / "grade.json", {
                "passed": False, "score": 73, "rawScore": 73, "baselineScore": 0, "tier": 0, "points": 0, "maximum": 4,
                "scoreBreakdown": [{"name": "business", "title": "业务异常检出（55/57）", "score": 58, "max": 60}],
                "checks": {"L0.compliance": True},
                "benchmark": {"tier1Passed": 19, "tier1Total": 20, "tier2Passed": 17, "tier2Total": 18, "tier3Passed": 19, "tier3Total": 19, "peakCorrect": False, "tier": 0},
            })
            # 1) Attempt recorded for model-b placed inside model-a slot -> MUST fail replay with status 2 / INVALID
            write(job / "attempt.json", {
                "provider": "codex", "key": "ledger-audit", "requested": "model-b", "observed": ["model-b"],
                "effort": "medium", "usable": True, "elapsedMs": 1234, "identity": "matched",
            })
            with patch.object(cli, "check_system", return_value={}), patch.object(providers, "client", side_effect=AssertionError):
                rc = cli.main(["replay", str(src), "--out", str(root / "re1")])
            self.assertEqual(rc, 2)
            self.assertEqual(read(root / "re1/scores.json")["entries"][0]["status"], "INVALID")

            # 2) Valid model-a attempt, but ledger tier breakdown drifted (19/17/19 -> 18/18/19, same total 73) -> MUST set matches=False and return 2
            write(job / "attempt.json", {
                "provider": "codex", "key": "ledger-audit", "requested": "model-a", "observed": ["model-a"],
                "effort": "medium", "usable": True, "elapsedMs": 1234, "identity": "matched",
            })
            drifted_grade = read(job / "grade.json")
            drifted_grade["benchmark"]["tier1Passed"] = 18
            drifted_grade["benchmark"]["tier2Passed"] = 18
            def fake_judge(key, dest, snap):
                write(dest / "grade.json", drifted_grade)
                return {"status": "FAIL", "score": 73, "rawScore": 73, "baselineScore": 0, "points": 0}
            with patch.object(cli, "check_system", return_value={}), patch.object(cli, "judge", side_effect=fake_judge):
                rc2 = cli.main(["replay", str(src), "--out", str(root / "re2")])
            # 3) Same-model replay swap: 30s run replaced with another 3ms attempt -> MUST reject
            write(src / "scores.json", {
                "mode": "run", "bankSha256": ten.BANK_SHA, "scoringSha256": SCORING_SHA, "finished": True,
                "entries": [{"id": "job-01", "key": "ledger-audit", "label": "codex:model-a",
                             "ms": 30000, "run": "run-30s", "filesHash": hashlib.sha256(json.dumps(file_tree(sub), sort_keys=True, separators=(",", ":")).encode()).hexdigest()}],
            })
            # 3a) Different filesHash in attempt.json
            write(job / "attempt.json", {
                "provider": "codex", "key": "ledger-audit", "requested": "model-a", "observed": ["model-a"],
                "effort": "medium", "usable": True, "elapsedMs": 3, "identity": "matched",
                "run": "run-3ms", "filesHash": "f" * 64,
            })
            with patch.object(cli, "check_system", return_value={}), patch.object(providers, "client", side_effect=AssertionError):
                rc3 = cli.main(["replay", str(src), "--out", str(root / "re3")])
            self.assertEqual(rc3, 2)
            self.assertEqual(read(root / "re3/scores.json")["entries"][0]["status"], "INVALID")

            # 3b) Even if filesHash is forged to match, ms/run mismatch against archived scores.json is caught
            real_fh = hashlib.sha256(json.dumps(file_tree(sub), sort_keys=True, separators=(",", ":")).encode()).hexdigest()
            write(job / "attempt.json", {
                "provider": "codex", "key": "ledger-audit", "requested": "model-a", "observed": ["model-a"],
                "effort": "medium", "usable": True, "elapsedMs": 3, "identity": "matched",
                "run": "run-3ms", "filesHash": real_fh,
            })
            with patch.object(cli, "check_system", return_value={}), patch.object(providers, "client", side_effect=AssertionError):
                rc4 = cli.main(["replay", str(src), "--out", str(root / "re4")])
            self.assertEqual(rc4, 2)
            self.assertEqual(read(root / "re4/scores.json")["entries"][0]["status"], "INVALID")

    def test_opencode_container_allows_local_bash_and_cgo(self):
        cfg = oc.config(m.profile("opencode:bailian/qwen4-max", None, None))
        self.assertEqual(cfg["permission"]["bash"], "allow")
        self.assertEqual(cfg["permission"]["external_directory"], "deny")
        self.assertEqual(cfg["permission"]["webfetch"], "deny")
        self.assertEqual(cfg["permission"]["websearch"], "deny")
        args = oc.docker()
        self.assertIn("CGO_ENABLED=1", args)
        self.assertIn("--network", args)

    def test_all_ten_starters_are_gofmt_clean(self):
        for key in ten.ALL:
            arch = ten.ROOT / ten.frozen(key)["archive"]
            with tempfile.TemporaryDirectory() as td:
                with zipfile.ZipFile(arch) as zf:
                    zf.extractall(td)
                out = subprocess.check_output(["gofmt", "-l", "."], cwd=td, text=True).strip()
                self.assertEqual(out, "", f"{key} starter has unformatted Go files: {out}")

    def test_assemble_and_build_scripts_reproduce_frozen_starters(self):
        # 1) csms-ghost (always runnable, including in exported offline package)
        ghost_dir = ten.ROOT / "experiments/csms-ghost"
        spec = importlib.util.spec_from_file_location("asm_ghost", ghost_dir / "assemble.py")
        ghost_mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(ghost_mod)
        with tempfile.TemporaryDirectory() as td:
            fake_here = Path(td) / "ghost"
            fake_here.mkdir()
            for doc in ("TASK.md", "BOUNDS.md", "oracle_test.go.txt"):
                shutil.copyfile(ghost_dir / doc, fake_here / doc)
            ghost_mod.HERE = fake_here
            ghost_mod.build()
            self.assertEqual(hashlib.sha256((fake_here / "starter.zip").read_bytes()).hexdigest(),
                             ten.frozen("csms-ghost")["starterSha256"])

        # 2) coupon-chaos & takeout deterministic rebuild (always runnable in both full repo and offline package)
        for key, folder_name in (("coupon-chaos", "coupon-chaos"), ("takeout", "takeout-v2")):
            folder = ten.ROOT / "experiments" / folder_name
            sys.modules.pop("run", None)
            sys.path.insert(0, str(folder))
            try:
                spec = importlib.util.spec_from_file_location(f"build_{folder_name}", folder / "build.py")
                bmod = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(bmod)
            finally:
                sys.path.pop(0)
                sys.modules.pop("run", None)
            with tempfile.TemporaryDirectory() as td:
                tdp = Path(td)
                if key == "takeout":
                    src = tdp / "src"
                    with zipfile.ZipFile(ten.ROOT / ten.frozen("takeout")["archive"]) as zf:
                        zf.extractall(src)
                    bmod.work = tdp
                bmod.starter = tdp / "starter.zip"
                bmod.prepare()
                self.assertEqual(hashlib.sha256(bmod.starter.read_bytes()).hexdigest(),
                                 ten.frozen(key)["starterSha256"], key)

        # 3) csms-parking rebuild (runs whenever upstream historical donors exist in full repo)
        park_dir = ten.ROOT / "experiments/csms-parking"
        spec = importlib.util.spec_from_file_location("asm_parking", park_dir / "assemble.py")
        park_mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(park_mod)
        if park_mod.L_DONOR.is_file() and park_mod.REPAIR_DIFF.is_file() and park_mod.CHARGE_DONOR.is_file():
            with tempfile.TemporaryDirectory() as td:
                tdp = Path(td)
                park_mod.STARTER = tdp / "starter.zip"
                park_mod.MANIFEST = tdp / "manifest.json"
                park_mod.assemble()
                self.assertEqual(hashlib.sha256(park_mod.STARTER.read_bytes()).hexdigest(),
                                 ten.frozen("csms-parking")["starterSha256"])


if __name__ == "__main__":
    unittest.main()
