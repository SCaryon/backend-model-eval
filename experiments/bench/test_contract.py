"""Shared counterexamples. Run on every registered handout, including offline pilots."""
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import cli
import ten
import go_checks as go
from delivery import missing_regressions, new_passed_tests
from engine import file_tree, files_digest, sha, write
from intake import InvalidDelivery, archive_files, check_layout, format_check, seal, verify_receipt
from registry import ALL, CANDIDATES, POLICIES
from scoring import acceptance_requirements, score_detail, validate_report
from wire import response_json, same_json, response_line


class Contract(unittest.TestCase):
    def test_frozen_inputs_and_claims_for_every_task(self):
        for key in POLICIES:
            with self.subTest(task=key):
                spec=ten.frozen(key)
                archive=ten.ROOT/spec["archive"]
                original=archive_files(archive,spec["starterSha256"])
                repository = CANDIDATES.get(key,{}).get("repository")
                fmt=None
                if repository:
                    from repository import runtime
                    fmt=runtime(CANDIDATES[key])/"toolkit/mac/bin/gofmt"
                format_check(archive,spec["starterSha256"],gofmt=fmt)
                hashes={p:sha(b) for p,b in original.items()}
                check_layout(hashes,original)
                modules=[p for p in original if Path(p).name=="go.mod"]
                self.assertTrue(modules)
                # Legacy protected-input checks do not apply to an open repository.
                for module in ([] if repository else modules):
                    with self.assertRaises(InvalidDelivery):
                        check_layout({**hashes,module:sha(b"changed")},original)
                with self.assertRaises(RuntimeError):
                    validate_report(key,dict(passed=True,checks={"protected":True}))
                checks=dict.fromkeys(acceptance_requirements(key),True)
                extra={}
                if repository:
                    groups={g:dict(ok=True) for g in CANDIDATES[key]["groups"]}
                    extra=dict(groups=groups,points=len(groups),maximum=len(groups),built_sha256="1"*64)
                validate_report(key,dict(passed=True,checks=checks,**extra))
                with self.assertRaises(RuntimeError):
                    validate_report(key,dict(passed=True,checks={**checks,"extra":1}))
                self.assertLess(score_detail(key,dict(passed=False,checks=checks))["score"],100)

    def test_drafts_cannot_be_dispatched(self):
        plan=cli.make_plan(cli.parse(["plan","--suite","all","--model","codex:demo"]))
        self.assertEqual(list(plan["tasks"]),list(ALL))
        for key in CANDIDATES:
            self.assertNotIn(key,plan["tasks"])
            self.assertEqual(cli.make_plan(cli.parse(["grade",key,"."]))["calls"],0)

    def test_replay_binds_semantics_and_exact_job_set(self):
        with tempfile.TemporaryDirectory() as t:
            path=Path(t)
            job=dict(id="job-01",key="split",label="local")
            plan=dict(entries=[job],bankSha256="b",scoringSha256="s")
            row=dict(**job,status="AC",score=100,filesHash="h")
            (path/job["id"]).mkdir()
            write(path/job["id"]/"grade.json",dict(passed=True,score=100,receipt={"filesHash":"h"}))
            def verify(entries):
                write(path/"scores.json",dict(plan,finished=True,entries=entries))
                cli.verify_saved_result(path,plan,job,"h",{})
            verify([row])
            for bad in ([],[row,row],[dict(row,matches=False)],[dict(row,score=True)],
                        [dict(row,status="FAIL")],[dict(row,filesHash="x")],[dict(row,score=90)]):
                with self.assertRaises(ValueError):
                    verify(bad)

    def test_seal_preserves_testdata_unicode_and_embedded_resources(self):
        with tempfile.TemporaryDirectory() as t:
            base=Path(t)
            src=base/"before"
            files=["internal/other.out/service.go","internal/testdata/data.yml",
                   "docs/协议.md","20","1","assets/some.tpl","testdata/a.yaml"]
            for name in files:
                (src/name).parent.mkdir(exist_ok=True,parents=True)
                (src/name).write_text(name)
            dest=base/"job"
            dest.mkdir()
            tree=seal(src,dest/"submission")
            write(dest/"files.json",tree)
            digest=verify_receipt(dest,tree,{"v":1})
            self.assertEqual(digest["filesHash"],files_digest(tree))
            with tarfile.open(fileobj=io.BytesIO(go.source_tar(dest/"submission"))) as archive:
                self.assertEqual(set(archive.getnames()),set(files))
            (dest/"submission"/"1").write_text("changed")
            write(dest/"files.json",file_tree(dest/"submission"))
            with self.assertRaises(ValueError):
                verify_receipt(dest,tree,{"v":1})

    def test_test_body_platform_and_old_cases(self):
        with tempfile.TemporaryDirectory() as t:
            base=Path(t)
            original={"go.mod":b"module sample\n","base_test.go":b"package q; func TestOld(t *testing.T){ t.Log(1) }"}
            (base/"base_test.go").write_bytes(original["base_test.go"])
            cases={"sample/TestNew":"pass"}
            self.assertEqual(missing_regressions(original,cases),["sample/TestOld"])
            (base/"extra_windows_test.go").write_text('package q; func TestNew(t *testing.T){ t.Log(1) }')
            (base/"extra_test.go").write_text('package q; func TestNew(t *testing.T){ ; {} }')
            self.assertEqual(new_passed_tests(base,original,cases),[])
            (base/"extra_test.go").write_text('package q; func TestNew(t *testing.T){ t.Log(1) }')
            self.assertEqual(new_passed_tests(base,original,cases),["sample/TestNew"])

    def test_long_output_and_same_named_subpackage(self):
        events=[dict(Package="sample",Action="output",Output="build failed " + "a"*2100000),
                dict(Package="sample",Action="pass",Test="TestX"),
                dict(Package="sample/TestX",Action="skip",Test="TestNotRun")]
        def parse(items):
            return go.parse_self_test_log("\n".join(json.dumps(e) for e in items))
        self.assertEqual(parse(events)["passedTests"],1)
        self.assertFalse(parse(events[2:])["hasExecutedTests"])
        self.assertFalse(parse(events+[dict(Action="build-fail")])["hasExecutedTests"])

    def test_wire_contract(self):
        for raw in ("ready",'{"pos":1,"pos":2}',"NaN","["*1500+"]"*1500):
            with self.assertRaises(AssertionError):
                response_json(raw)
        self.assertFalse(same_json({"n":[True]},{"n":[1]}))
        self.assertFalse(same_json((False,), (0,)))
        r,w=os.pipe()
        with os.fdopen(r,"rb") as reader,os.fdopen(w,"wb",buffering=0) as writer:
            writer.write(b'{"ready":true}')
            with self.assertRaises(TimeoutError):
                response_line(reader,.04)
            writer.write(b'{"ready":true}\n')
            self.assertEqual(response_json(response_line(reader,.5)),{"ready":True})

    @unittest.skipUnless(os.getenv("BENCH_TEST_DOCKER")=="1","offline Docker integration")
    def test_build_includes_independent_commands_and_broken_packages(self):
        with tempfile.TemporaryDirectory() as t:
            src=Path(t)
            (src/"go.mod").write_text("module test.local/demo\n\ngo 1.24.3\n")
            (src/"cmd/app").mkdir(parents=True)
            (src/"cmd/app/main.go").write_text("package main; func main(){}")
            (src/"internal/extra.out").mkdir(parents=True)
            for content in ("package main; func other(){}",'package extra; var size int="wrong"'):
                (src/"internal/extra.out/test.go").write_text(content)
                with self.assertRaises(subprocess.CalledProcessError):
                    go.build_binary(src,"./cmd/app",src/"binary",vendor=False)

    @unittest.skipUnless(os.getenv("BENCH_TEST_DOCKER")=="1","offline Docker integration")
    def test_build_contract_for_every_task(self):
        """Go through the actual CLI, not a patched return value or helper alone."""
        for key in POLICIES:
            with self.subTest(key=key), tempfile.TemporaryDirectory() as tmp:
                spec = ten.frozen(key)
                archive = ten.ROOT/spec["archive"]
                data = archive_files(archive,spec["starterSha256"])
                source = Path(tmp)/"source"
                output = Path(tmp)/"grade"
                for name,body in data.items():
                    dest = source/name
                    dest.parent.mkdir(parents=True,exist_ok=True)
                    dest.write_bytes(body)
                # Use an otherwise buildable app where the handout intentionally has no entry.
                if key=="coupon-chaos":
                    entry = source/"cmd/server/main.go"
                    entry.parent.mkdir(parents=True,exist_ok=True)
                    entry.write_bytes((archive.parent/"reference.go.txt").read_bytes())
                first_module = next(Path(name).parent for name in data
                                    if Path(name).name=="go.mod" and
                                    not name.startswith(("third_party/","vendor/")) and
                                    (not name.startswith("server/") or CANDIDATES.get(key,{}).get("repository")))
                base = {"raft-kv":"internal/raft","lsm-quant":"internal/engine"}.get(key,"internal")
                extra = source/first_module/base/"unused.out/extra.go"
                if CANDIDATES.get(key,{}).get("repository"):
                    # Only the deployed product and its dependencies are required
                    # to run. A broken unrelated package is tested diagnostically.
                    extra=source/CANDIDATES[key]["directory"]/"cmd/mattermost/invalid.go"
                extra.parent.mkdir(parents=True,exist_ok=True)
                # A global variable is independently forbidden on Raft. Isolate a pure type error.
                extra.write_text('package extra\nfunc Size() int { return "three" }\n')
                p = subprocess.run([sys.executable,"-B",HERE/"cli.py","grade",key,source,"--out",output],
                                   text=True,capture_output=True,timeout=650)
                self.assertEqual(p.returncode,1,(p.stderr+p.stdout)[-490:])
                result = json.loads((output/"job-01/grade.json").read_bytes())
                self.assertFalse(result["passed"])
                self.assertEqual(result["score"],0)
                self.assertIs(result["checks"].get("compile",result["checks"].get("L0.compile",
                             result["checks"].get("build"))),False, result["checks"])


if __name__=="__main__":
    unittest.main()
