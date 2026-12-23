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

        # Partial takeout: basic(25) + late(20) + takeover(1/2 -> 12) + self(15) + perf(15) = 87
        t_score, t_bd = score_report("takeout", {
            "passed": False,
            "checks": {
                "build": True, "README": True, "tests": True, "self.race": True,
                "basic.L1.boot": True, "basic.L0.debit": True, "basic.phaseComplete": True,
                "late.L1.boot": True, "late.L0.late": True, "late.phaseComplete": True,
                "takeover.L1.boot": True, "takeover.L2.crash": True, "takeover.L2.stall": False, "takeover.phaseComplete": True,
                "performance.L1.boot": True, "performance.L3.performance": True, "performance.phaseComplete": True,
            },
        })
        self.assertEqual(t_score, 87)
        self.assertEqual(sum(x["max"] for x in t_bd), MAX_SCORE)

        # Split: 30/33 scenarios + 3 module tests -> 15 + round(85*30/33)=77 -> 92
        split_checks = {"protected": True, "orders.tests": True, "stock.tests": True, "dispatch.tests": True}
        for i in range(1, 4):
            split_checks[f"{i}.orders"] = True
            split_checks[f"{i}.stock"] = True
            split_checks[f"{i}.dispatch"] = False
            for bits in range(8):
                split_checks[f"{i}.{bits:03b}"] = True
        self.assertEqual(score_report("split", {"passed": False, "checks": split_checks})[0], 92)

        # Move: regression(15) + legacy(25) + 0/3 migrations -> 40
        self.assertEqual(score_report("move", {
            "passed": False,
            "checks": {"regression": True, "legacy": True, "messages.517": False, "messages.2049": False, "messages.8193": False},
        })[0], 40)

        # B: 11/12 cases + regression -> 16 + 11*7 = 93
        b_checks = {"protected": True, "regression": True, "business": False}
        for name in ("TestContinuation", "TestPartnerFailure", "TestLegacy", "TestDeskStatement",
                     "TestRegisterClock", "TestRegisterReader", "TestRegisterQueue",
                     "TestRebuildClock", "TestRebuildReader", "TestRebuildQueue", "TestMixedShifts"):
            b_checks[name] = True
        b_checks["TestFractions"] = False
        self.assertEqual(score_report("B", {"passed": False, "checks": b_checks})[0], 93)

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


if __name__ == "__main__":
    unittest.main()
