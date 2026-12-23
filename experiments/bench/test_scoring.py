"""Verify unified 0-100 scoring across all ten tasks and guard against past sandbox/vendor bugs."""
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lan_board
import opencode_meter as m
import opencode_runner as oc
import scoreboard
from scoring import MAX_SCORE, score_report
import ten


class ScoringTests(unittest.TestCase):
    def test_ledger_audit_granular_and_tier_scores(self):
        base = {
            "L0.compliance": True,
            "L0.selfAndRaceTests": True,
            "TestL0_ZeroFalsePositiveAcross60NoisyHealthyBatches": True,
            "TestL0_ConcurrentImmutabilityAndContextCancellation": True,
        }
        # Non-compliant -> 0
        self.assertEqual(score_report("ledger-audit", {"compliant": False, "checks": {"L0.compliance": False}})[0], 0)
        # Helium-like 56/57 business cases -> 15 + round(60*56/57) = 74
        s56, bd = score_report("ledger-audit", {
            "compliant": True, "passed": False, "tier": 0, "checks": base,
            "benchmark": {"tier1Passed": 19, "tier1Total": 20, "tier2Passed": 18, "tier2Total": 18, "tier3Passed": 19, "tier3Total": 19, "peakCorrect": False},
        })
        self.assertEqual(s56, 74)
        self.assertEqual(sum(x["max"] for x in bd), MAX_SCORE)
        # Tier 3 with peakCorrect (over perf budget) -> 15 + 60 + 10 = 85
        s85, _ = score_report("ledger-audit", {
            "compliant": True, "passed": True, "tier": 3, "checks": base,
            "benchmark": {"tier1Passed": 20, "tier1Total": 20, "tier2Passed": 18, "tier2Total": 18, "tier3Passed": 19, "tier3Total": 19, "peakCorrect": True},
        })
        self.assertEqual(s85, 85)
        # Tier 4 full -> 100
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
        for tier, expected in ((0, 30), (1, 55), (2, 70), (3, 85), (4, 100)):
            score, bd = score_report("lsm-quant", {"compliant": True, "passed": tier >= 1, "tier": tier, "checks": l0})
            self.assertEqual(score, expected)
            self.assertEqual(sum(x["max"] for x in bd), MAX_SCORE)

    def test_csms_ghost_and_raft_and_parking(self):
        g_partial, _ = score_report("csms-ghost", {
            "compliant": True, "passed": False, "level": 1,
            "checks": {
                "L0.compliance": True,
                "L0.existingAndSelfTestsWithRace": True,
                "TestGhost1_ConcurrentMultiUserTokenAndSessionIsolation": False,
                "TestGhost2_TimeoutRetryPayloadIntegrityUnderSlowPartner": False,
                "TestGhost3_ChargerHotPathIsolationUnderSlowPartnerAndDisk": True,
            },
        })
        self.assertEqual(g_partial, 40)
        r_partial, _ = score_report("raft-kv", {
            "compliant": True, "passed": False, "level": 2,
            "checks": {
                "L0.compliance": True,
                "L0.selfAndRaceTests": True,
                "TestOracleSelfCheckLinearizabilitySolver": True,
                "TestL1_ElectionAndMinorityLeaderStaleReadTrap": True,
                "TestL2_Figure8PartitionAndCrashPersistence": True,
                "TestL3_SnapshotCompactionAndInstallSnapshotRace": False,
                "TestL4_UnreliableChaosPartitionLinearizability": False,
            },
        })
        self.assertEqual(r_partial, 55)
        p_five, _ = score_report("csms-parking", {
            "compliant": True, "passed": False, "points": 5,
            "checks": {
                "L0.compliance": True,
                "L0.legacyAndSelfTests": True,
                "TestL1_YAMLConfigValidation": True,
                "TestL1_GracePeriodMultiPauseAndExactVAT": False,
                "TestL1_WithinGraceNoParkingCharge": True,
                "TestL2_LiveTariffHotUpdateInFlightIsolationAndCredit": True,
                "TestL2_CrashRestartAndLegacyStateBackwardCompat": True,
                "TestL2_OfflineBackfillHistoricalTimestamps": True,
            },
        })
        self.assertEqual(p_five, 86)

    def test_service_split_move_and_legacy_tasks(self):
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

        # Partial takeout: basic(25) + late(20) + takeover(4/5 -> 20) + self(15) + perf(15) = 95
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
            **{f"takeover.{k}": True for k in ("L0.crash", "L0.logs", "L0.stall", "L2.crash")},
            "takeover.L2.stall": False,
            "performance.L1.boot": True, "performance.phaseComplete": True,
            **{f"performance.{k}": True for k in ("L0.load0", "L0.load1", "L0.load2", "L0.load3", "L0.load4", "L0.logs", "L3.performance")},
        }
        t_score, t_bd = score_report("takeout", {"passed": False, "checks": full_takeout_checks})
        self.assertEqual(t_score, 95)
        self.assertEqual(sum(x["max"] for x in t_bd), MAX_SCORE)

        # Interruption must NEVER score higher than completing with failures (fixed denominator).
        base_pass_8 = (
            "L0.auth", "L0.debit", "L0.logs", "L0.refunds", "L0.stock",
            "L1.atomic", "L1.confirm", "L1.idempotency",
        )
        base_fail_5 = ("L1.refundConflict", "L1.refundExceeded", "L1.reject", "L2.concurrentRefund", "L2.reverseOrder")
        completed_fail = dict(full_takeout_checks, **{"takeover.L2.stall": True})
        for k in base_fail_5:
            completed_fail[f"basic.{k}"] = False
        interrupted = dict(completed_fail)
        for k in base_fail_5:
            del interrupted[f"basic.{k}"]
        interrupted["basic.phaseComplete"] = False
        s_full, _ = score_report("takeout", {"passed": True, "checks": dict(full_takeout_checks, **{"takeover.L2.stall": True})})
        s_done, _ = score_report("takeout", {"passed": False, "checks": completed_fail})
        s_cut, _ = score_report("takeout", {"passed": False, "checks": interrupted})
        self.assertEqual(s_full, 100)
        self.assertEqual(s_done, 90)
        self.assertEqual(s_cut, 90)
        self.assertLessEqual(s_cut, s_done)

        # Coupon-chaos interrupted mid-basic also uses fixed denominator (11 items)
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
        c_cut = dict(c_full)
        for k in ("L1.threshold", "L2.claimQuota", "L2.remainderReturns"):
            del c_cut[f"basic.{k}"]
        c_cut["basic.phaseComplete"] = False
        c_done = dict(c_full)
        for k in ("L1.threshold", "L2.claimQuota", "L2.remainderReturns"):
            c_done[f"basic.{k}"] = False
        self.assertEqual(score_report("coupon-chaos", {"passed": True, "checks": c_full})[0], 100)
        self.assertEqual(score_report("coupon-chaos", {"passed": False, "checks": c_cut})[0],
                         score_report("coupon-chaos", {"passed": False, "checks": c_done})[0])

        # Split: 30/33 scenarios + 3 module tests -> 15 + round(85*30/33)=77 -> 92
        split_checks = {"protected": True, "compile": True, "orders.tests": True, "stock.tests": True, "dispatch.tests": True}
        for i in range(1, 4):
            split_checks[f"{i}.orders"] = True
            split_checks[f"{i}.stock"] = True
            split_checks[f"{i}.dispatch"] = False
            for bits in range(8):
                split_checks[f"{i}.{bits:03b}"] = True
        self.assertEqual(score_report("split", {"passed": False, "checks": split_checks})[0], 92)

        # Split compile failure on any single module MUST score 0
        split_bad_compile = dict(split_checks, compile=False, **{"dispatch.tests": False})
        self.assertEqual(score_report("split", {"passed": False, "checks": split_bad_compile})[0], 0)
        # Also catch compile failure via diagnostics when legacy native.json lacks checks["compile"]
        split_legacy_compile = {k: v for k, v in split_checks.items() if k != "compile"}
        self.assertEqual(score_report("split", {
            "passed": False, "checks": split_legacy_compile,
            "diagnostics": {"failures": [{"name": "dispatch", "failure": "dispatch compile failed"}]},
        })[0], 0)

        # Move: regression(15) + legacy(25) + 0/3 migrations -> 40
        self.assertEqual(score_report("move", {
            "passed": False,
            "checks": {"regression": True, "legacy": True, "messages.517": False, "messages.2049": False, "messages.8193": False},
        })[0], 40)

        # B: 11/12 cases + regression -> 16 + 11*7 = 93
        b_checks = {"protected": True, "compile": True, "regression": True, "business": False}
        for name in ("TestContinuation", "TestPartnerFailure", "TestLegacy", "TestDeskStatement",
                     "TestRegisterClock", "TestRegisterReader", "TestRegisterQueue",
                     "TestRebuildClock", "TestRebuildReader", "TestRebuildQueue", "TestMixedShifts"):
            b_checks[name] = True
        b_checks["TestFractions"] = False
        self.assertEqual(score_report("B", {"passed": False, "checks": b_checks})[0], 93)

        # B compile failure on any added/existing package MUST score 0
        self.assertEqual(score_report("B", {
            "passed": False, "checks": dict(b_checks, compile=False, regression=False),
        })[0], 0)
        self.assertEqual(score_report("B", {
            "passed": False, "checks": {k: v for k, v in b_checks.items() if k != "compile"},
            "diagnostics": {"submitted": {"failure": "compile", "buildFailed": ["example/internal/broken"]}},
        })[0], 0)

    def test_standings_rank_by_total_score_then_time(self):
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
        flat = [dict(item, label=lbl) for lbl, items in groups.items() for item in items]
        lan_ranked = lan_board.standings(flat)
        self.assertEqual([(r["label"], r["rank"], r["score"]) for r in lan_ranked], [
            ("model-c", 1, 180), ("model-b", 2, 180), ("model-a", 3, 170),
        ])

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

    def test_csms_assemble_scripts_reproduce_frozen_starters(self):
        import hashlib, importlib.util, shutil
        for key in ("csms-parking", "csms-ghost"):
            folder = ten.ROOT / "experiments" / key
            spec = importlib.util.spec_from_file_location(f"asm_{key}", folder / "assemble.py")
            mod = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(mod)
            expected_sha = ten.frozen(key)["starterSha256"]
            with tempfile.TemporaryDirectory() as td:
                tdp = Path(td)
                if key == "csms-parking":
                    mod.STARTER = tdp / "starter.zip"
                    mod.MANIFEST = tdp / "manifest.json"
                    mod.assemble()
                    rebuilt = mod.STARTER
                else:
                    fake_here = tdp / "ghost"
                    fake_here.mkdir()
                    for doc in ("TASK.md", "BOUNDS.md", "oracle_test.go.txt"):
                        shutil.copyfile(folder / doc, fake_here / doc)
                    mod.HERE = fake_here
                    mod.build()
                    rebuilt = fake_here / "starter.zip"
                self.assertEqual(hashlib.sha256(rebuilt.read_bytes()).hexdigest(), expected_sha)


if __name__ == "__main__":
    unittest.main()
