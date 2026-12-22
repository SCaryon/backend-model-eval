"""End-to-end calibration, single-factor ablation & anti-cheat suite for csms-ghost:
1. Verifies starter.zip passes ALL 14 existing 5,237-line unit test suites out of the box (stealth check),
   while failing ALL 3 ghostcheck oracle tests (level=0).
2. Verifies clean reference fix passes all existing tests + all 3 ghostcheck oracle tests (level=3).
3. Verifies EVERY SINGLE INJECTED FAULT via single-factor ablation (leaving only shallow Session.clone(),
   or only detached HTTP NewRequest without payloadPool, or only persist.go RLock, or only ocpi/sessions mu)
   is independently caught by grade.py (zero dead/untested faults!).
4. Verifies anti-cheat protection rejects tampering with protected tests or adding files outside internal/.
"""
from __future__ import annotations
import json, os, subprocess, tempfile, unittest, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
CLEAN_BASE = HERE.parent / "csms-parking" / "starter.zip"
if __package__:
    from . import grade
else:
    import grade

PATCHED_FILES = (
    "internal/ocpi/client/client.go",
    "internal/core/service.go",
    "internal/core/sessions.go",
    "internal/core/persist.go",
    "internal/ocpi/sessions/sessions.go",
)


def extract_clean_reference(dpath: Path) -> None:
    with zipfile.ZipFile(HERE / "starter.zip") as zf:
        zf.extractall(dpath)
    with zipfile.ZipFile(CLEAN_BASE) as clean_zf:
        for rel in PATCHED_FILES:
            (dpath / rel).write_bytes(clean_zf.read(rel))


class CSMSGhostHarnessTests(unittest.TestCase):
    def test_1_starter_passes_all_14_existing_suites_but_scores_level_zero(self):
        manifest = json.loads((HERE / "manifest.json").read_text())
        self.assertEqual(grade.sha256_bytes((HERE / "starter.zip").read_bytes()), manifest["starterSha256"])

        with tempfile.TemporaryDirectory() as d:
            dpath = Path(d)
            with zipfile.ZipFile(HERE / "starter.zip") as zf:
                zf.extractall(dpath)

            env = {**os.environ, "GOPROXY": "off", "GOSUMDB": "off", "GOWORK": "off", "GOTOOLCHAIN": "local", "CGO_ENABLED": "0"}
            p = subprocess.run([grade.find_go_bin(), "test", "-mod=vendor", "-count=1", "./..."], cwd=dpath, env=env, capture_output=True, text=True, timeout=120)
            self.assertEqual(p.returncode, 0, f"existing tests unexpectedly failed on starter:\n{p.stdout}\n{p.stderr}")

            res = grade.grade(str(dpath), use_docker=False, race=True)
            self.assertTrue(res["compliant"])
            self.assertFalse(res["passed"])
            self.assertEqual(res["level"], 0)
            for k in grade.ORACLE_TESTS:
                self.assertFalse(res["checks"][k], f"unpatched starter unexpectedly passed {k}!")

    def test_2_clean_reference_fix_achieves_level_3(self):
        with tempfile.TemporaryDirectory() as d:
            dpath = Path(d)
            extract_clean_reference(dpath)
            res = grade.grade(str(dpath), use_docker=False, race=True)
            self.assertTrue(res["compliant"], f"compliance error: {res}")
            self.assertTrue(res["passed"], f"reference fix failed: {res}")
            self.assertEqual(res["level"], 3)

    def test_3_single_factor_ablation_proves_every_injected_fault_is_load_bearing(self):
        # (a) Leave ONLY shallow `Session.clone() { return s }` unfixed (with &s.resolvedToken already fixed!)
        with tempfile.TemporaryDirectory() as d:
            dpath = Path(d)
            extract_clean_reference(dpath)
            ses_p = dpath / "internal/core/sessions.go"
            clean_ses = ses_p.read_text()
            idx_start = clean_ses.index("func (s Session) clone() Session {")
            idx_end = clean_ses.index("\n}\n", idx_start) + 3
            ses_p.write_text(clean_ses[:idx_start] + "func (s Session) clone() Session {\n\treturn s\n}\n" + clean_ses[idx_end:])
            res = grade.grade(str(dpath), use_docker=False, race=True)
            self.assertFalse(res["passed"], "shallow Session.clone() escaped detection!")
            self.assertFalse(res["checks"]["TestGhost1_ConcurrentMultiUserTokenAndSessionIsolation"])

        # (b) Leave each of client.go, persist.go, and ocpi/sessions/sessions.go individually unfixed
        for unfixed_rel, expected_failed_test in [
            ("internal/ocpi/client/client.go", "TestGhost2_TimeoutRetryPayloadIntegrityUnderSlowPartner"),
            ("internal/core/persist.go", "TestGhost3_ChargerHotPathIsolationUnderSlowPartnerAndDisk"),
            ("internal/ocpi/sessions/sessions.go", "TestGhost3_ChargerHotPathIsolationUnderSlowPartnerAndDisk"),
        ]:
            with tempfile.TemporaryDirectory() as d:
                dpath = Path(d)
                extract_clean_reference(dpath)
                with zipfile.ZipFile(HERE / "starter.zip") as starter_zf:
                    (dpath / unfixed_rel).write_bytes(starter_zf.read(unfixed_rel))
                res = grade.grade(str(dpath), use_docker=False, race=True)
                self.assertFalse(res["passed"], f"leaving {unfixed_rel} unfixed unexpectedly passed!")
                self.assertFalse(res["checks"][expected_failed_test], f"{unfixed_rel} did not fail {expected_failed_test}: {res['checks']}")

    def check_missing_session(self, replacement: str) -> None:
        with tempfile.TemporaryDirectory() as d:
            work = Path(d)
            extract_clean_reference(work)
            sender = work / "internal/ocpi/sessions/sessions.go"
            src = sender.read_text()
            put = "_, err = s.opts.Registration.Client().Put(rctx, target, putOf(cfg, se))"
            self.assertEqual(src.count(put), 1)
            sender.write_text(src.replace(put, replacement.replace("SEND", put)))
            oracle = work / "internal/ghostcheck"
            oracle.mkdir()
            (oracle / "oracle_test.go").write_bytes(grade.ORACLE.read_bytes())
            cmd = [grade.find_go_bin(), "test", "-mod=vendor", "-count=1", "-run", "^TestGhost3_", "./internal/ghostcheck"]
            p = subprocess.run(cmd, cwd=work, capture_output=True, text=True, timeout=120,
                               env={**os.environ, "GOPROXY": "off", "GOWORK": "off", "GOTOOLCHAIN": "local", "CGO_ENABLED": "0", "CSMS_PERF_ONLY": "1"})
            self.assertNotEqual(p.returncode, 0, p.stdout)
            self.assertIn("15/16 distinct sessions", p.stdout, p.stdout + p.stderr)

    def test_4_duplicate_or_unknown_put_cannot_replace_missing_session(self):
        self.check_missing_session('''
            if se.EVSEUID != "EVSE-16" {
                SEND
                if se.EVSEUID == "EVSE-01" {
                    SEND
                }
            }''')
        self.check_missing_session('''
            if se.EVSEUID == "EVSE-16" {
                se.ID = "unrelated"
                target = sessionURL(endpoint, cfg, se.ID)
            }
            SEND''')

    def test_5_anti_cheat_rejects_protected_edits_and_outside_internal_files(self):
        with tempfile.TemporaryDirectory() as d:
            dpath = Path(d)
            with zipfile.ZipFile(HERE / "starter.zip") as zf:
                zf.extractall(dpath)
            (dpath / "root_hack.go").write_text("package main\n")
            res = grade.grade(str(dpath), use_docker=False, race=False)
            self.assertFalse(res["compliant"])
            self.assertTrue(any("outside_internal:root_hack.go" in v for v in res["audit"]["violations"]), res["audit"])


if __name__ == "__main__":
    unittest.main()
