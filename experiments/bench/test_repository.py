"""Repository trials must not enter the official suite or share its leaderboard."""
import contextlib
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
import cli
import lan_board
import ten
from engine import read, write, sha
from scoring import score_detail,validate_report
from registry import CANDIDATES


@unittest.skipUnless("mention-live" in CANDIDATES,"local repository trial")
class RepositoryTrial(unittest.TestCase):
    key="mention-live"

    def args(self,op):
        return [op,"--trial","--task",self.key,"--model","codex:demo","--effort","medium"]

    def test_named_trial_only(self):
        with contextlib.redirect_stderr(io.StringIO()):
            for argv in (["plan","--trial"],["plan","--task",self.key],self.args("plan")+["--suite","all"],
                         self.args("plan")+["--task","move"]):
                with self.assertRaises(SystemExit):cli.parse(argv)
        self.assertNotIn(self.key,cli.make_plan(cli.parse(["plan","--suite","all"]))["tasks"])
        plan=cli.make_plan(cli.parse(self.args("plan")))
        self.assertEqual(plan["calls"],1)
        self.assertNotEqual(plan["bankSha256"],ten.BANK_SHA)
        self.assertIn("experiments/bench/repository.py",plan["launcher"])

    def test_no_review_no_launch(self):
        with tempfile.TemporaryDirectory() as t,patch.object(cli,"check_system") as system:
            sys.path.insert(0,str(HERE.parent/"review"))
            try:
                import rounds
                with patch.object(rounds,"BASE",Path(t)):
                    with self.assertRaisesRegex(ValueError,"不足三轮"):
                        cli.main(self.args("run"))
                    system.assert_not_called()
            finally:
                sys.path.pop(0)

    def test_changed_inputs_invalidate_replay(self):
        plan=cli.make_plan(cli.parse(self.args("run")))
        with tempfile.TemporaryDirectory() as t:
            f=Path(t)/"plan.json"
            write(f,plan)
            args=cli.parse(["replay",t])
            self.assertEqual(cli.make_plan(args)["calls"],0)
            plan["tasks"][self.key]["runtime"]["old"]="0"*64
            plan["bankSha256"]=sha(ten.trial_bank(plan["tasks"]))
            write(f,plan)
            with self.assertRaisesRegex(ValueError,"题包或裁判"):
                cli.make_plan(args)

    def test_changed_trial_adapter_separates_board_and_blocks_replay(self):
        plan=cli.make_plan(cli.parse(self.args("run")+["--board"]))
        key="experiments/bench/repository.py"
        judges=plan["tasks"][self.key]["judges"]
        self.assertEqual(judges[key],sha((HERE/"repository.py").read_bytes()))
        original=plan["bankSha256"]
        judges[key]="0"*64
        changed=sha(ten.trial_bank(plan["tasks"]))
        self.assertNotEqual(original,changed)
        self.assertNotEqual(sha((changed+":"+ten.SCORE_SHA).encode()),
                            sha((original+":"+ten.SCORE_SHA).encode()))
        plan["bankSha256"]=changed
        with tempfile.TemporaryDirectory() as t:
            write(Path(t)/"plan.json",plan)
            with self.assertRaisesRegex(ValueError,"题包或裁判"):
                cli.make_plan(cli.parse(["replay",t]))

    def test_public_view_only_trial(self):
        with tempfile.TemporaryDirectory() as t:
            folder=Path(t)
            plan=cli.make_plan(cli.parse(self.args("run")+["--board"]))
            row=plan["entries"][0]
            job=folder/row["id"]
            job.mkdir()
            write(job/"request.json",{})
            with patch.object(ten,"BOARD",folder/"never"):
                ten.board_rows(folder,plan,[dict(row,status="AC",score=100,points=9,ms=1100,
                    identity="matched",filesHash="private")],True)
            self.assertFalse((folder/"never").exists())
            source=folder/"trial-board/tasks.json"
            with patch.object(lan_board,"DEFAULT",source),patch.object(lan_board,"OVERLAYS",source.parent/"entries"):
                data=lan_board.public_scores(source)
            self.assertEqual(list(data["tasks"]),[self.key])
            self.assertEqual(data["standings"][0]["rank"],1)
            self.assertNotIn("private",json.dumps(data))

    def test_saved_aggregate_cannot_change_failed_groups(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t)
            plan=cli.make_plan(cli.parse(["grade",self.key,t]))
            job=plan["entries"][0]
            where=root/job["id"]
            where.mkdir()
            groups=CANDIDATES[self.key]["groups"]
            checks={"compile":True,**{"business."+g:g!="thread" for g in groups}}
            report=dict(passed=False,points=len(groups)-1,maximum=len(groups),checks=checks,
                        groups={g:dict(ok=g!="thread") for g in groups},built_sha256="a"*64)
            write(where/"grade.json",report)
            row=dict(**job,filesHash="fixture",status="FAIL",points=len(groups)-1,failed=["business.thread"])
            for change in ({},{"points":0},{"failed":["business.direct"]}):
                write(root/"scores.json",dict(finished=True,entries=[{**row,**change}],
                    bankSha256=plan["bankSha256"],scoringSha256=plan["scoringSha256"]))
                if not change:
                    cli.verify_saved_result(root,plan,job,"fixture",{})
                else:
                    with self.assertRaisesRegex(ValueError,"汇总成绩"):
                        cli.verify_saved_result(root,plan,job,"fixture",{})

    @unittest.skipUnless(os.environ.get("BENCH_TEST_DOCKER")=="1","offline build")
    def test_output_not_unrelated_experiment_is_graded(self):
        import repository
        from intake import archive_files
        with tempfile.TemporaryDirectory() as t:
            task=ten.frozen(self.key)
            src=Path(t)/"source"
            for name,data in archive_files(ten.ROOT/task["archive"],task["starterSha256"]).items():
                file=src/name
                file.parent.mkdir(exist_ok=True,parents=True)
                file.write_bytes(data)
            bad=src/"server/experiment_tmp/problems.go"
            bad.parent.mkdir()
            bad.write_text('package experiment_tmp\nfunc f() int { return "not an int" }\n')
            (src/"server/go.mod").write_bytes((src/"server/go.mod").read_bytes()+b"\n// build inputs may change\n")
            evidence={}
            exe=Path(t)/"binary"
            # Strict mode (default for mention-live) rejects broken extra packages.
            self.assertFalse(repository.build(CANDIDATES[self.key],src,exe,evidence))
            self.assertFalse(evidence["allPackagesBuilt"])
            # Diagnostic-only mode preserves the built entry binary.
            relaxed={**CANDIDATES[self.key],"requireAllPackagesBuild":False}
            evidence2={}
            self.assertTrue(repository.build(relaxed,src,exe,evidence2))
            self.assertFalse(evidence2["allPackagesBuilt"])
            self.assertEqual(exe.read_bytes()[:4],b"\x7fELF")

    def test_changed_go_packages_and_build_gate_enforcement(self):
        import repository, subprocess
        with tempfile.TemporaryDirectory() as t:
            src=Path(t)/"sub"
            (src/"server/channels/app").mkdir(parents=True)
            (src/"server/channels/delpkg").mkdir(parents=True)
            (src/"server/channels/move_src").mkdir(parents=True)
            (src/"server/channels/move_dst").mkdir(parents=True)
            (src/"server/public/model").mkdir(parents=True)
            (src/"server/vendor/dep").mkdir(parents=True)
            (src/"server/channels/app/post.go").write_text("package app\n// modified\n")
            # Only deleted a .go file in delpkg while keep_test.go remains.
            (src/"server/channels/delpkg/keep_test.go").write_text("package delpkg\n")
            # Moved helper.go from move_src to move_dst while move_src still has a_test.go.
            (src/"server/channels/move_src/a_test.go").write_text("package move_src\n")
            (src/"server/channels/move_dst/helper.go").write_text("package move_dst\n")
            (src/"server/public/model/post.go").write_text("package model\n// unchanged\n")
            (src/"server/vendor/dep/x.go").write_text("package dep\n")
            original={
                "server/channels/app/post.go": b"package app\n",
                "server/channels/delpkg/keep_test.go": b"package delpkg\n",
                "server/channels/delpkg/removed.go": b"package delpkg\n",
                "server/channels/move_src/a_test.go": b"package move_src\n",
                "server/channels/move_src/helper.go": b"package move_src\n",
                # Entirely deleted package: directory no longer has any .go file, must be excluded.
                "server/channels/obsolete/gone.go": b"package obsolete\n",
                "server/public/model/post.go": b"package model\n// unchanged\n",
            }
            pkgs=repository.changed_go_packages(src,original,"server")
            self.assertEqual(pkgs,["./channels/app","./channels/delpkg","./channels/move_dst","./channels/move_src"])
            spec=dict(CANDIDATES[self.key])
            exe=Path(t)/"out.bin"
            fake_elf=b"\x7fELF"+b"\x00"*16
            with patch.object(repository,"builder",return_value="sha256:"+"a"*64):
                # Exit 44 (broken extra package): rejected when requireAllPackagesBuild=True, accepted when False
                with patch.object(repository.subprocess,"run",return_value=subprocess.CompletedProcess([],44,fake_elf,b"broken pkg")):
                    diag={}
                    self.assertFalse(repository.build(spec,src,exe,diag,changed_packages=pkgs))
                    self.assertFalse(diag["allPackagesBuilt"])
                    self.assertEqual(diag["stage"],"extra-packages")
                    diag_relaxed={}
                    self.assertTrue(repository.build({**spec,"requireAllPackagesBuild":False},src,exe,diag_relaxed,changed_packages=pkgs))
                    self.assertFalse(diag_relaxed["allPackagesBuilt"])
                # Exit 45 (broken existing tests in changed package): rejected when compileChangedTests=True
                with patch.object(repository.subprocess,"run",return_value=subprocess.CompletedProcess([],45,fake_elf,b"broken test")):
                    diag_t={}
                    self.assertFalse(repository.build(spec,src,exe,diag_t,changed_packages=pkgs))
                    self.assertFalse(diag_t["changedTestsBuilt"])
                    self.assertEqual(diag_t["stage"],"changed-tests")
                # Exit 0: passes and writes binary
                with patch.object(repository.subprocess,"run",return_value=subprocess.CompletedProcess([],0,fake_elf,b"")):
                    diag_ok={}
                    self.assertTrue(repository.build(spec,src,exe,diag_ok,changed_packages=pkgs))
                    self.assertTrue(diag_ok["allPackagesBuilt"] and diag_ok["changedTestsBuilt"])

    def test_preflight_verify_builder_image_rejects_wrong_go_or_arch_or_spec(self):
        import repository, subprocess
        with tempfile.TemporaryDirectory() as t:
            root=Path(t)
            expected_spec={"goVersion":"1.27.5","containerArch":"arm64","modsIndexSha256":"abc123"}
            write(root/"runtime-spec.json",expected_spec)
            spec_text=json.dumps(expected_spec)
            ok_out=f"go version go1.27.5 linux/arm64\narm64\n{spec_text}\n"
            with patch.object(repository.subprocess,"run",return_value=subprocess.CompletedProcess([],0,ok_out,"")):
                repository.verify_builder_image("sha256:"+"a"*64,root)
            # Swapped to plain Go 1.24.3 image without /opt/offline/runtime-spec.json
            with patch.object(repository.subprocess,"run",return_value=subprocess.CompletedProcess([],1,"","No such file")):
                with self.assertRaisesRegex(ValueError,"离线依赖规格"):
                    repository.verify_builder_image("sha256:"+"b"*64,root)
            # Wrong Go version inside image
            bad_go=f"go version go1.24.3 linux/arm64\narm64\n{spec_text}\n"
            with patch.object(repository.subprocess,"run",return_value=subprocess.CompletedProcess([],0,bad_go,"")):
                with self.assertRaisesRegex(ValueError,"Go 版本不符"):
                    repository.verify_builder_image("sha256:"+"c"*64,root)
            # Wrong target arch inside image
            bad_arch=f"go version go1.27.5 linux/amd64\namd64\n{spec_text}\n"
            with patch.object(repository.subprocess,"run",return_value=subprocess.CompletedProcess([],0,bad_arch,"")):
                with self.assertRaisesRegex(ValueError,"目标架构不符"):
                    repository.verify_builder_image("sha256:"+"d"*64,root)
            # Embedded runtime-spec.json differs from host runtime-spec.json
            bad_spec=json.dumps({**expected_spec,"modsIndexSha256":"tampered"})
            bad_spec_out=f"go version go1.27.5 linux/arm64\narm64\n{bad_spec}\n"
            with patch.object(repository.subprocess,"run",return_value=subprocess.CompletedProcess([],0,bad_spec_out,"")):
                with self.assertRaisesRegex(ValueError,"冻结规格与宿主机"):
                    repository.verify_builder_image("sha256:"+"e"*64,root)

    def test_cross_machine_bank_hash_ignores_volatile_builder_id(self):
        import zipfile
        spec=CANDIDATES[self.key]
        # Every repository business group MUST be registered in lan_board.CHECKS.
        for g in spec["groups"]:
            self.assertIn("business."+g, lan_board.CHECKS)
        with tempfile.TemporaryDirectory() as t:
            root=Path(t)
            archive=root/"starter.zip"
            with zipfile.ZipFile(archive,"w") as z:
                z.writestr("TASK.md","demo")
            fake_sha=sha(archive.read_bytes())
            def make_cache(name,bid,kit):
                c=root/name
                (c/"seed/server/i18n").mkdir(parents=True)
                (c/"seed/server/templates").mkdir(parents=True)
                (c/"seed/server/i18n/en.json").write_text("{}")
                (c/"seed/server/templates/a.html").write_text("<p/>")
                (c/"old").write_bytes(b"\x7fELF-deterministic-old")
                write(c/"runtime-spec.json",{"goVersion":"1.27.5","starterSha256":fake_sha})
                (c/"builder.id").write_text(bid+"\n")
                (c/"toolkit.sha256").write_text(kit+"\n")
                return c
            c1=make_cache("host-mac","sha256:"+"1"*64,"a"*64)
            c2=make_cache("host-linux","sha256:"+"2"*64,"b"*64)
            fake_spec={**spec,"starterSha256":fake_sha}
            rel_archive=Path(".local/bench-candidates")/self.key/fake_sha/"starter.zip"
            (root/rel_archive).parent.mkdir(parents=True,exist_ok=True)
            (root/rel_archive).write_bytes(archive.read_bytes())
            (root/"experiments"/self.key/"judge").mkdir(parents=True,exist_ok=True)
            write(root/"experiments"/self.key/"candidate.json",fake_spec)
            (root/"experiments"/self.key/"judge/business.py").write_text("# fixture\n")
            (root/"experiments/bench").mkdir(parents=True,exist_ok=True)
            for mod in ("repository.py","go_checks.py","intake.py","wire.py"):
                (root/"experiments/bench"/mod).write_bytes((HERE/mod).read_bytes())
            with patch.dict(ten.CANDIDATES,{self.key:fake_spec}), patch.object(ten,"ROOT",root):
                with patch.dict(os.environ,{"MM_BUILD_CACHE":str(c1)}):
                    t1=ten.frozen(self.key)
                with patch.dict(os.environ,{"MM_BUILD_CACHE":str(c2)}):
                    t2=ten.frozen(self.key)
                self.assertEqual(t1["runtime"],t2["runtime"])
                self.assertNotIn("builder.id",t1["runtime"])
                self.assertNotIn("toolkit.sha256",t1["runtime"])
                # Changing deterministic runtime-spec.json or old binary MUST change digest.
                (c2/"old").write_bytes(b"\x7fELF-different")
                with patch.dict(os.environ,{"MM_BUILD_CACHE":str(c2)}):
                    t3=ten.frozen(self.key)
                self.assertNotEqual(t1["runtime"],t3["runtime"])

    def test_group_evidence_must_match_actual_checks(self):
        groups=CANDIDATES[self.key]["groups"]
        values={"compile":True,**{"business."+k:True for k in groups}}
        report=dict(checks=values,passed=True,groups={g:dict(ok=True) for g in groups},points=len(groups),maximum=len(groups),built_sha256="1"*64)
        validate_report(self.key,report)
        self.assertEqual(score_detail(self.key,report)["score"],100)
        for bad in ({"built_sha256":None},{"maximum":1},{"points":1},{"groups":{}},{"checks":{"compile":True}},{"passed":False}):
            with self.assertRaises(RuntimeError):
                validate_report(self.key,{**report,**bad})
        values["business."+groups[-1]]=False
        report["passed"]=False
        report["points"]-=1
        report["groups"][groups[-1]]["ok"]=False
        validate_report(self.key,report)
        self.assertLess(score_detail(self.key,report)["score"],100)


if __name__=='__main__':
    unittest.main()
