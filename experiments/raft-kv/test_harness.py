"""Verification & red-team regression suite for raft-kv:
- Verifies starter integrity, Persister.Save(state, nil) contract, and WGL indeterminate-write solver under -race.
- Verifies Go AST anti-cheat blocks backtick imports, sibling-package banned imports, and package-level mutable globals.
"""
from __future__ import annotations
import json, tempfile, unittest, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
if __package__:
    from . import grade
else:
    import grade


class RaftKVHarnessTests(unittest.TestCase):
    def test_starter_integrity_and_wgl_indeterminate_solver_passes_under_race(self):
        manifest = json.loads((HERE / "manifest.json").read_text())
        self.assertEqual(grade.sha256_bytes((HERE / "starter.zip").read_bytes()), manifest["starterSha256"])

        with tempfile.TemporaryDirectory() as d:
            dpath = Path(d)
            with zipfile.ZipFile(HERE / "starter.zip") as zf:
                zf.extractall(dpath)
            res = grade.grade(str(dpath), use_docker=False, race=True)
            self.assertTrue(res["compliant"], f"starter violated compliance: {res}")
            self.assertTrue(res["checks"]["L0.selfAndRaceTests"])
            self.assertEqual(res["diagnostics"]["oracleStderr"], "", f"oracle compile error: {res['diagnostics']}")
            self.assertTrue(res["checks"]["TestOracleSelfCheckLinearizabilitySolver"])
            self.assertIn("TestL1_ElectionAndMinorityLeaderStaleReadTrap", res["diagnostics"]["oracleFailures"])
            for k in grade.ORACLE_TESTS[1:]:
                self.assertFalse(res["checks"][k], f"stub unexpectedly passed {k}")
            self.assertEqual(res["level"], 0)
            self.assertFalse(res["passed"])

    def test_ast_anti_cheat_blocks_backtick_imports_sibling_pkgs_and_mutable_globals(self):
        # 1. Backtick raw-string import `os` inside internal/raft
        with tempfile.TemporaryDirectory() as d:
            dpath = Path(d)
            with zipfile.ZipFile(HERE / "starter.zip") as zf:
                zf.extractall(dpath)
            rf = dpath / "internal/raft/hack.go"
            rf.write_text('package raft\nimport rawOS `os`\nvar _ = rawOS.Getpid\n')
            res = grade.grade(str(dpath), use_docker=False, race=False)
            self.assertFalse(res["compliant"])
            self.assertTrue(any("banned_import:internal/raft/hack.go:os" in v for v in res["audit"]["violations"]), res["audit"])

        # 2. Sibling helper package sneaking banned import & mutable global map (the exact red-team PoC vector!)
        with tempfile.TemporaryDirectory() as d:
            dpath = Path(d)
            with zipfile.ZipFile(HERE / "starter.zip") as zf:
                zf.extractall(dpath)
            sneak = dpath / "internal/sneak"
            sneak.mkdir(parents=True)
            (sneak / "hub.go").write_text('package sneak\nimport "net"\nvar GlobalBus = map[int]string{}\nvar _ = net.IPv4len\n')
            res = grade.grade(str(dpath), use_docker=False, race=False)
            self.assertFalse(res["compliant"])
            viols = res["audit"]["violations"]
            self.assertTrue(any("banned_import:internal/sneak/hub.go:net" in v for v in viols), viols)
            self.assertTrue(any("mutable_package_global:internal/sneak/hub.go" in v for v in viols), viols)

        # 3. Standard-library singleton registry bypass (`expvar` + `func init()`) blocked by allowlist & init ban!
        with tempfile.TemporaryDirectory() as d:
            dpath = Path(d)
            with zipfile.ZipFile(HERE / "starter.zip") as zf:
                zf.extractall(dpath)
            (dpath / "internal/raft/expvar_hack.go").write_text(
                'package raft\nimport "expvar"\nfunc init() { _ = expvar.Get("bus") }\n'
            )
            res = grade.grade(str(dpath), use_docker=False, race=False)
            self.assertFalse(res["compliant"])
            viols = res["audit"]["violations"]
            self.assertTrue(any("banned_import:internal/raft/expvar_hack.go:expvar" in v for v in viols), viols)
            self.assertTrue(any("banned_init_func:internal/raft/expvar_hack.go" in v for v in viols), viols)


if __name__ == "__main__":
    unittest.main()
