"""Verification & red-team regression suite for raft-kv:
- Verifies starter integrity, Persister.Save(state, nil) contract, and WGL indeterminate-write solver under -race.
- Verifies Go AST anti-cheat blocks backtick imports, sibling-package banned imports, and package-level mutable globals.
"""
from __future__ import annotations
import json, os, subprocess, tempfile, unittest, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
if __package__:
    from . import grade
else:
    import grade


class RaftKVHarnessTests(unittest.TestCase):
    def test_full_reference(self):
        with tempfile.TemporaryDirectory() as d:
            with zipfile.ZipFile(grade.STARTER) as zf:
                zf.extractall(d)
            for pkg, unit in [("raft", "raft"), ("kv", "client"), ("kv", "server")]:
                data = (HERE / "testdata/reference" / (unit + ".go.txt")).read_bytes()
                (Path(d) / "internal" / pkg / (unit + ".go")).write_bytes(data)
            result = grade.grade(d, race=True)
            self.assertTrue(result["passed"], result)
            self.assertEqual(result["level"], 4)

    def test_all_minority_pairs_and_directional_delivery(self):
        with tempfile.TemporaryDirectory() as d:
            work = Path(d)
            with zipfile.ZipFile(grade.STARTER) as zf:
                zf.extractall(work)
            oracle = work / "internal/raftcheck"
            oracle.mkdir()
            (oracle / "oracle_test.go").write_bytes(grade.ORACLE.read_bytes())
            (oracle / "topology_test.go").write_bytes((HERE / "testdata/topology_test.go.txt").read_bytes())
            p = subprocess.run(
                [grade.find_go_bin(), "test", "-race", "-count=1", "-v", "-run", "^TestOracleTopology$", "./internal/raftcheck"],
                cwd=work, env={**os.environ, "GOPROXY": "off", "GOWORK": "off", "GOTOOLCHAIN": "local", "CGO_ENABLED": "1"},
                text=True, capture_output=True, timeout=60)
            self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
            self.assertIn("--- PASS: TestOracleTopology", p.stdout)

    def test_scripted_apply_and_client_histories(self):
        # Exercise the actual hidden tests with deterministic event sources.
        # The doubles are not submissions and never enter the candidate grader.
        cases = [
            ("L2", "normal", None),
            ("L2", "slow", None),
            ("L2", "lost", "conflicting commit at index"),
            ("L2", "gap", "non-contiguous ApplyMsg"),
            ("L2", "duplicate", "non-contiguous ApplyMsg"),
            ("L2", "noLeader", "expected one leader"),
            ("L4", "normal", None),
            ("L4", "stalledPhase", "no progress in one-way cycle 0"),
            ("L4", "noCAS", "CAS on missing key"),
        ]
        for level, scenario, failure in cases:
            with self.subTest(level=level, scenario=scenario), tempfile.TemporaryDirectory() as d:
                work = Path(d)
                with zipfile.ZipFile(grade.STARTER) as zf:
                    zf.extractall(work)
                fixture, target = ("apply_stream", "raft/raft") if level == "L2" else ("client", "kv/client")
                source = (HERE / "testdata" / f"{fixture}.go.txt").read_text()
                self.assertEqual(source.count('const scenario = "normal"'), 1)
                (work / f"internal/{target}.go").write_text(
                    source.replace('const scenario = "normal"', f'const scenario = "{scenario}"'))
                oracle = work / "internal/raftcheck"
                oracle.mkdir()
                (oracle / "oracle_test.go").write_bytes(grade.ORACLE.read_bytes())
                p = subprocess.run(
                    [grade.find_go_bin(), "test", "-race", "-count=1", "-v", "-run", f"^Test{level}_", "./internal/raftcheck"],
                    cwd=work, env={**os.environ, "GOPROXY": "off", "GOWORK": "off", "GOTOOLCHAIN": "local", "CGO_ENABLED": "1"},
                    text=True, capture_output=True, timeout=60)
                self.assertIn(f"=== RUN   Test{level}_", p.stdout, p.stderr)
                self.assertNotIn("DATA RACE", p.stdout)
                if level == "L4":
                    for phase in ("partition", "one-way", "down", "restarted", "healed"):
                        self.assertEqual(p.stdout.count(f"phase={phase} completed="), 2)
                if failure:
                    self.assertNotEqual(p.returncode, 0)
                    self.assertIn(failure, p.stdout, p.stderr)
                else:
                    self.assertEqual(p.returncode, 0, p.stdout + p.stderr)

    def test_declared_imports_and_sentinel_aliases(self):
        with tempfile.TemporaryDirectory() as d:
            work = Path(d)
            with zipfile.ZipFile(grade.STARTER) as zf:
                zf.extractall(work)
            package = work / "internal/raft"
            (package / "messages.go").write_text(
                'package raft\nimport (e "errors"; f "fmt"; _ "encoding/xml")\n'
                'var ErrBusy = e.New("busy")\nvar ErrWait = f.Errorf("wait")\n')
            (package / "sentinel.go").write_text('package raft\nimport . "errors"\nvar ErrStop = New("stop")\n')
            manifest = json.loads(grade.MANIFEST.read_text())
            self.assertEqual(grade.inspect_workspace(work, manifest)["violations"], [])
            (work / "other.go").write_text("package raftkv\n")
            self.assertIn("outside_internal:other.go", grade.inspect_workspace(work, manifest)["violations"])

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
