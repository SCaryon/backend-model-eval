"""Local counterexamples. No remote model, login or production scoreboard."""
import contextlib
import importlib.util
import io
import json
from pathlib import Path
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch
import zipfile

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import delivery
import ledger_review
import service_checks
from scoring import score_detail
from ten import frozen

SERVICES = ("takeout-v2", "coupon-chaos")


def load(folder, name):
    spec = importlib.util.spec_from_file_location(name, HERE.parent/folder/(name+".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class FairnessTests(unittest.TestCase):
    def test_embedded_resources_preserved_and_dependencies_protected(self):
        for folder in SERVICES:
            with self.subTest(folder=folder), tempfile.TemporaryDirectory() as tmp:
                source = Path(tmp)/"src"
                with patch.dict(sys.modules, {"run":load(folder, "run")}):
                    build = load(folder, "build")
                build.work = Path(tmp)
                with zipfile.ZipFile(build.starter) as z:
                    z.extractall(source)
                files = {"cmd/server/defaults.yml":b"port: 8080", "assets/layout.tmpl":b"{{ .Name }}",
                         "static/logo.dat":b"\x01\x00", "defaults.yaml":b"port: 8080"}
                for name, body in files.items():
                    path=source/name
                    path.parent.mkdir(exist_ok=True,parents=True)
                    path.write_bytes(body)
                with patch.object(build.subprocess, "run") as run, contextlib.redirect_stdout(io.StringIO()):
                    run.return_value.stdout=b"\x7fELF"
                    build.build(source)
                    data = run.call_args.kwargs["input"]
                    with tarfile.open(fileobj=io.BytesIO(data)) as tar:
                        for name, body in files.items():
                            self.assertEqual(tar.extractfile(name).read(),body)
                    (source/"go.mod").write_text("changed")
                    with self.assertRaises(ValueError):
                        build.build(source)
                    self.assertEqual(run.call_count,1)

    def test_failed_initialization_is_a_candidate_verdict(self):
        for folder in SERVICES:
            d=load(folder,"driver")
            def call(host,path,*args,**kwargs):
                return (200,{}) if path=="/healthz" else (501,{})
            with self.subTest(folder=folder), patch.object(d,"call",side_effect=call), \
                    patch.object(d,"Sink"),patch.object(d.threading,"Thread"), \
                    patch.object(sys,"argv",["driver","basic"]),contextlib.redirect_stdout(io.StringIO()):
                d.main()
                self.assertTrue(d.checks["L1.boot"])
                self.assertFalse(d.checks["phaseComplete"])
                self.assertEqual(d.metrics["failedPrerequisite"],"sku initialization")
                with patch.object(d,"basic",side_effect=RuntimeError("judge error")):
                    with self.assertRaisesRegex(RuntimeError,"judge error"):
                        d.main()

    def test_cache_probe_needs_reads_hits_and_correct_stock(self):
        for reads,hits,stock,ok in [(0,110,60,False),(110,0,60,False),(100,100,59,False),
                                   (99,200,60,False),(200,99,60,False),(100,100,60,True)]:
            snapshots=iter([(5,10),(5+reads,10+hits)])
            r=service_checks.check_hot_reads(lambda node:stock,60,lambda:next(snapshots))
            self.assertEqual(r['cachePassed'],ok)
        sample={"cmdstat_set":"calls=110,failed_calls=0","cmdstat_info":"calls=600,failed_calls=0"}
        with patch.object(service_checks,"_info",side_effect=[sample,{"keyspace_hits":"110"}]):
            self.assertEqual(service_checks.redis_sample(),(0,110))

    def test_remainder_cannot_make_a_refund_negative(self):
        d=load("coupon-chaos","driver")
        self.assertEqual(d.allocate_shares([100,100,1],200),[1,0,0])
        self.assertEqual(d.allocate_shares([1]*8,7),[1]+[0]*7)
        self.assertEqual(d.allocate_shares([100]*3,100),[67,67,66])

    def test_only_named_test_imports_are_eligible(self):
        for pkg in ("regexp","regexp/syntax"):
            for path,allowed in (("internal/kv/cancel_test.go",True),("internal/kv/client.go",False)):
                audit={"violations":[f"banned_import:{path}:{pkg}"]}
                self.assertEqual(bool(ledger_review.eligible(audit)),allowed)

    def test_new_test_must_run_and_have_a_body_in_the_matching_package(self):
        with tempfile.TemporaryDirectory() as tmp:
            src=Path(tmp)
            original={"go.mod":b"module example.org/m\n",
                      "old_test.go":b"package m\nfunc TestOld(){println(1)}"}
            for name,data in original.items():
                (src/name).write_bytes(data)
            (src/"new_test.go").write_text("""package m
import "testing"
func TestSkip(t *testing.T) { t.Skip() }
func TestEmpty(t *testing.T) { /* TODO */ }
func TestFresh(t *testing.T) { if 3 < 2 { t.Fatal() } }
""")
            cases={"example.org/m/TestSkip":"skip","example.org/m/TestOld":"pass",
                   "example.org/m/TestEmpty":"pass","other/TestFresh":"pass"}
            self.assertEqual(delivery.new_passed_tests(src,original,cases),[])
            cases["example.org/m/TestFresh"]="pass"
            self.assertEqual(delivery.new_passed_tests(src,original,cases),["example.org/m/TestFresh"])

    def test_legacy_file_policy_and_text_notes(self):
        allowed={"internal/a.go":b"package a","cmd/x/new_test.go":b"package x",
                 "internal/testdata/rows.json":b"[]","DIAGNOSIS.md":b"diagnosis"}
        bad={"internal/demo.py":b"pass","internal/testdata/sample.py":b"pass",
             "cmd/new.go":b"package main","internal/testdata/log.txt":b"\x00","out.bin":b"\xff"}
        self.assertEqual(delivery.forbidden_legacy_additions({**allowed,**bad},{}),sorted(bad))
        self.assertFalse(delivery.text_body(b"\xef\xbb\xbf   \n"))
        self.assertFalse(delivery.text_body(b"\x00"))
        self.assertTrue(delivery.text_body("复验方法".encode()))

    def test_delivery_deduction_after_normalization_and_floor(self):
        checks={"regression":True,"legacy":True,**{"messages."+n:True for n in ("517","2049","8193")}}
        for notes,tests,want in [(False,False,90),(True,False,95),(False,True,95),(True,True,100)]:
            flags={"delivery.notes":notes,"delivery.tests":tests}
            result=score_detail("move",{"checks":dict(checks,**flags)})
            self.assertEqual(result["rawScore"],100)
            self.assertEqual(result["score"],want)
            self.assertEqual(result["deliveryPenalty"],100-want)
            self.assertEqual(score_detail("move",{"checks":flags})["score"],0)
        for key in ("B","move","split"):
            with zipfile.ZipFile(HERE.parents[1]/frozen(key)["archive"]) as z:
                self.assertIn("各扣 5 分",z.read("README.md").decode())

    def test_no_log_or_document_only_service_points(self):
        for key in ("takeout", "coupon-chaos"):
            for boot in (False, True):
                checks = {"README": True, "tests": True, "self.race": True,
                          "basic.L1.boot": boot, "basic.L0.logs": True, "basic.L0.auth": False,
                          "performance.L1.boot": boot, "performance.L0.logs": True,
                          "performance.L0.load0": False}
                self.assertEqual(score_detail(key, {"checks":checks})["score"], 0)
                if boot:
                    checks["basic.L0.auth"] = True
                    detail = score_detail(key, {"checks":checks})
                    self.assertGreater(detail["score"], 0)
                    self.assertEqual(next(t for t in detail["breakdown"]
                                          if t["name"]=="performance_correctness")["score"], 0)

    def test_malformed_stock_and_service_deadline(self):
        for folder in SERVICES:
            d = load(folder, "driver")
            reader = getattr(d, "stock", None) or d.get_stock
            for value in (None, "60", [], True, -5, 60.0):
                with self.subTest(folder=folder, value=value), patch.object(d, "call", return_value=(200, {"stock": value})):
                    self.assertEqual(reader("x"), -1)
            with patch.object(d, "call", return_value=(200, {"stock": 60})):
                self.assertEqual(reader("x"), 60)
        self.assertEqual(service_checks.stock_value(503, {"stock": 60}), -1)
        for busy in (False, True):
            now = [0]
            @service_checks.time_requests(240, clock=lambda:now[0])
            def call():
                now[0] += 8 if busy else 0
            for _ in range(27):
                call()
            now[0] = 222
            if busy:
                with self.assertRaises(service_checks.CandidateFailure):
                    call()
            else:
                call()

    def test_dev_runner_classifies_only_confirmed_test_failures(self):
        import subprocess
        for folder in SERVICES:
            with patch.dict(sys.modules, {"run":load(folder, "run")}):
                dev = load(folder, "dev")
            def fake_docker(*args, **kw):
                if args[0] == "exec":
                    return "accepting connections"
                if args[0] == "inspect":
                    return "true"
                return ""
            for error, code in ((subprocess.CalledProcessError(1, "test"), 10),
                                (subprocess.CalledProcessError(3, "test"), 10),
                                (subprocess.TimeoutExpired("test", 320), 11),
                                (subprocess.CalledProcessError(137, "test"), 12),
                                (subprocess.CalledProcessError(125, "test"), None)):
                with self.subTest(folder=folder, code=code), tempfile.TemporaryDirectory() as directory, \
                        patch.object(dev, "docker", side_effect=fake_docker), \
                        patch.object(dev.subprocess, "run", side_effect=error):
                    with self.assertRaises(SystemExit if code else subprocess.CalledProcessError) as caught:
                        dev.test(directory)
                    if code:
                        self.assertEqual(caught.exception.code, code)

    def test_forbidden_build_inputs_and_raft_global_state(self):
        for folder in ("lsm-quant", "raft-kv"):
            g = load(folder, "grade")
            with self.subTest(folder=folder), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                with zipfile.ZipFile(g.STARTER) as z:
                    z.extractall(root)
                pkg = root / "internal" / "extra"
                pkg.mkdir()
                manifest = json.loads(g.MANIFEST.read_bytes())
                (pkg / "example.s").write_text("")
                (pkg / "example.go").write_text("//go:build linux\npackage extra\nfunc NoBody()\n")
                violations = g.inspect_workspace(root, manifest)["violations"]
                for kind in ("non_go_build_input", "banned_directive", "bodyless_func_decl"):
                    self.assertTrue(any(v.startswith(kind + ":") for v in violations), violations)
                if folder == "raft-kv":
                    (pkg / "defs.go").write_text('package extra\nimport "errors"\nvar errTest = errors.New("example")\n')
                    (pkg / "other.go").write_text('package extra\nvar _ = len("abc")\nfunc f(){errTest = nil}\n')
                    violations = g.run_ast_audit(root)
                    for kind in ("invalid_blank_var", "mutated_sentinel_global"):
                        self.assertTrue(any(v.startswith(kind + ":") for v in violations), violations)

    def test_test_only_read_only_os_and_shadowed_names(self):
        for key in ("ledger-audit", "raft-kv"):
            g = load(key, "grade")
            g.AST_AUDITOR_GO = ledger_review.test_auditor(g.AST_AUDITOR_GO, True)
            with self.subTest(key=key), tempfile.TemporaryDirectory() as tmp:
                pkg = Path(tmp)/"internal"/"pkg"
                pkg.mkdir(parents=True)
                (pkg/"read_test.go").write_text('''package pkg
import "os"
func testRead() {
    _, _ = os.Open("file.go")
    _, _ = os.DirFS("."), os.ErrNotExist
    os := struct{ X int }{}
    _ = os.X
}
''')
                self.assertEqual(g.run_ast_audit(Path(tmp)), [])

    def test_parking_build_outputs_never_exempt_vendor_changes(self):
        g = load("csms-parking", "grade")
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            with zipfile.ZipFile(g.STARTER) as z:
                z.extractall(root)
            manifest = json.loads(g.MANIFEST.read_bytes())
            for name in ("cover.out", "demo.test", "mem.prof", "local.exe"):
                (root/name).write_bytes(b"local")
            self.assertTrue(g.inspect_workspace(root, manifest)["compliant"])
            (root/"vendor/new.out").write_bytes(b"changed")
            self.assertFalse(g.inspect_workspace(root, manifest)["compliant"])

    def test_lan_and_batch_keep_missing_time_tied(self):
        import lan_board, scoreboard
        rows = [{"label": name, "status": "FAIL", "score": 70, **time}
                for name, time in (("a", {"ms": 400}), ("b", {}), ("c", {"ms": 100}))]
        a = lan_board.standings(rows)
        b = scoreboard.standings({x["label"]: [x] for x in rows})
        self.assertEqual(a, b)
        self.assertEqual([(g["rank"],g["penaltyMs"]) for g in a],[(1,400),(1,None),(1,100)])


if __name__=="__main__":
    unittest.main()
