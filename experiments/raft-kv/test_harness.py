"""Verification suite for raft-kv starter, anti-cheat rules, and WGL linearizability oracle."""
import json, tempfile, unittest, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
if __package__:
    from . import grade
else:
    import grade


class RaftKVHarnessTests(unittest.TestCase):
    def test_starter_integrity_and_wgl_solver_passes_under_race(self):
        manifest = json.loads((HERE / "manifest.json").read_text())
        self.assertEqual(grade.sha256_bytes((HERE / "starter.zip").read_bytes()), manifest["starterSha256"])

        with tempfile.TemporaryDirectory() as d:
            dpath = Path(d)
            with zipfile.ZipFile(HERE / "starter.zip") as zf:
                zf.extractall(dpath)
            res = grade.grade(str(dpath), use_docker=False, race=True)
            self.assertTrue(res["compliant"])
            self.assertTrue(res["checks"]["L0.selfAndRaceTests"])
            # WGL solver self-check inside oracle_test.go must compile and pass under -race!
            self.assertEqual(res["diagnostics"]["oracleStderr"], "", f"oracle compile error: {res['diagnostics']}")
            self.assertTrue(res["checks"]["TestOracleSelfCheckLinearizabilitySolver"])
            for k in grade.ORACLE_TESTS[1:]:
                self.assertFalse(res["checks"][k], f"stub unexpectedly passed {k}")
            self.assertEqual(res["level"], 0)
            self.assertFalse(res["passed"])

    def test_anti_cheat_rejects_banned_imports_and_protected_edits(self):
        with tempfile.TemporaryDirectory() as d:
            dpath = Path(d)
            with zipfile.ZipFile(HERE / "starter.zip") as zf:
                zf.extractall(dpath)
            rf = dpath / "internal/raft/raft.go"
            rf.write_text('package raft\nimport "os"\nvar _ = os.Getpid\n' + rf.read_text()[len("package raft\n"):])
            res = grade.grade(str(dpath), use_docker=False, race=False)
            self.assertFalse(res["compliant"])
            self.assertTrue(any("banned_import" in v for v in res["audit"]["violations"]))


if __name__ == "__main__":
    unittest.main()
