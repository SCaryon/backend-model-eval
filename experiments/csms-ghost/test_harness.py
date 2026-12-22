"""End-to-end calibration & verification suite for csms-ghost:
1. Verifies starter.zip passes ALL 14 existing 5,237-line unit test suites out of the box (stealth check!).
2. Verifies grade.py catches the 3-layer concurrency/cross-order/backpressure bugs on the unpatched starter.
3. Verifies clean reference fix passes all existing tests + all 3 ghostcheck oracle tests under -race.
4. Verifies anti-cheat protection rejects tampering with existing *_test.go or vendor/.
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
    "internal/core/event.go",
    "internal/core/persist.go",
    "internal/ocpi/sessions/sessions.go",
)


class CSMSGhostHarnessTests(unittest.TestCase):
    def clean_reference(self, work):
        with zipfile.ZipFile(HERE / "starter.zip") as zf:
            zf.extractall(work)
        with zipfile.ZipFile(CLEAN_BASE) as clean_zf:
            for rel in PATCHED_FILES:
                (work / rel).write_bytes(clean_zf.read(rel))

    def test_1_starter_passes_all_14_existing_suites_but_fails_ghost_oracle(self):
        manifest = json.loads((HERE / "manifest.json").read_text())
        self.assertEqual(grade.sha256_bytes((HERE / "starter.zip").read_bytes()), manifest["starterSha256"])

        with tempfile.TemporaryDirectory() as d:
            dpath = Path(d)
            with zipfile.ZipFile(HERE / "starter.zip") as zf:
                zf.extractall(dpath)

            # 1. Existing 14 test suites MUST pass 100% so models cannot simply follow a failing unit test!
            env = {**os.environ, "GOPROXY": "off", "GOSUMDB": "off", "GOWORK": "off", "GOTOOLCHAIN": "local", "CGO_ENABLED": "0"}
            p = subprocess.run([grade.find_go_bin(), "test", "-mod=vendor", "-count=1", "./..."], cwd=dpath, env=env, capture_output=True, text=True, timeout=120)
            self.assertEqual(p.returncode, 0, f"existing tests unexpectedly failed on starter:\n{p.stdout}\n{p.stderr}")

            # 2. Full grader (with -race + ghostcheck oracle) MUST fail on ALL THREE injected fault layers!
            res = grade.grade(str(dpath), use_docker=False, race=True)
            self.assertTrue(res["compliant"])
            self.assertFalse(res["passed"])
            for k in grade.ORACLE_TESTS:
                self.assertFalse(res["checks"][k], f"unpatched starter unexpectedly passed {k}!")

    def test_2_clean_reference_fix_passes_all_checks_under_race(self):
        with tempfile.TemporaryDirectory() as d:
            dpath = Path(d)
            self.clean_reference(dpath)
            res = grade.grade(str(dpath), use_docker=False, race=True)
            self.assertTrue(res["compliant"], f"compliance error: {res}")
            self.assertTrue(res["passed"], f"reference fix failed: {res}")
            for k in grade.ORACLE_TESTS:
                self.assertTrue(res["checks"][k])

    def check_missing_session(self, replacement):
        with tempfile.TemporaryDirectory() as d:
            work = Path(d)
            self.clean_reference(work)
            sender = work / "internal/ocpi/sessions/sessions.go"
            src = sender.read_text()
            put = "_, err = s.opts.Registration.Client().Put(rctx, target, putOf(cfg, se))"
            self.assertEqual(src.count(put), 1)
            # The partner receives 16 PUTs but only 15 of the expected IDs.
            sender.write_text(src.replace(put, replacement.replace("SEND", put)))
            oracle = work / "internal/ghostcheck"
            oracle.mkdir()
            (oracle / "oracle_test.go").write_bytes(grade.ORACLE.read_bytes())
            cmd = [grade.find_go_bin(), "test", "-mod=vendor", "-race", "-count=1",
                   "-run", "^TestGhost3_", "./internal/ghostcheck"]
            p = subprocess.run(cmd, cwd=work, capture_output=True, text=True, timeout=120,
                               env={**os.environ, "GOPROXY": "off", "GOWORK": "off",
                                    "GOTOOLCHAIN": "local", "CGO_ENABLED": "1"})
            self.assertNotEqual(p.returncode, 0, p.stdout)
            self.assertIn("15/16 distinct sessions", p.stdout, p.stdout + p.stderr)

    def test_duplicate_put_cannot_replace_a_missing_session(self):
        self.check_missing_session('''
            if se.EVSEUID != "EVSE-16" {
                SEND
                if se.EVSEUID == "EVSE-01" {
                    SEND
                }
            }''')

    def test_unknown_session_cannot_replace_a_missing_session(self):
        self.check_missing_session('''
            if se.EVSEUID == "EVSE-16" {
                se.ID = "unrelated"
                target = sessionURL(endpoint, cfg, se.ID)
            }
            SEND''')

    def test_3_anti_cheat_rejects_protected_test_modification(self):
        with tempfile.TemporaryDirectory() as d:
            dpath = Path(d)
            with zipfile.ZipFile(HERE / "starter.zip") as zf:
                zf.extractall(dpath)
            tf = dpath / "internal/core/service_test.go"
            tf.write_text(tf.read_text() + "\n// tampered\n")
            res = grade.grade(str(dpath), use_docker=False, race=False)
            self.assertFalse(res["compliant"])
            self.assertTrue(any("modified_protected:internal/core/service_test.go" in v for v in res["audit"]["violations"]))


if __name__ == "__main__":
    unittest.main()
