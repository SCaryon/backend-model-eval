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
            self.assertTrue(repository.build(CANDIDATES[self.key],src,exe,evidence))
            self.assertFalse(evidence["allPackagesBuilt"])
            self.assertEqual(exe.read_bytes()[:4],b"\x7fELF")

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
