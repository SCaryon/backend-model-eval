"""No model calls. Exercise the real session launch path with local event fixtures."""
import contextlib
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
import cli
from engine import read, write, file_tree, fingerprint
from judging import judge
import providers
from scoreboard import render

FAKE = r'''#!/bin/sh
set -eu
case "$*" in
  --version) echo fixture-1; exit 0 ;;
  *"conversations list"*) echo 'No saved conversations found.'; exit 0 ;;
  *"login status"*|*"login --status"*) exit 0 ;;
esac
test -f TASK.md && test -f BOUNDS.md && test ! -f grade.py && test ! -f oracle_test.go.txt || exit 2
case "$*" in
  *"--gemini_dir"*)
    while test "$1" != "--log-file"; do shift; done
    printf 'enabling terminal sandbox\nConversation using project ID: isolated-test\n' > "$2"
    echo '{"event":"init","init":{"model":"demo-medium","conversation_id":"sample-a"}}'
    echo '{"event":"result","result":{"status":"SUCCESS","conversation_id":"sample-a"}}'
    ;;
  *)
    cat >/dev/null
    echo '{"type":"thread.started","thread_id":"sample-c"}'
    echo '{"type":"turn.completed","usage":{"output_tokens":4}}'
    ;;
esac
'''


class RunnerTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.dir=Path(self.temp.name)
        self.out=self.dir/"results"
        self.fake=self.dir/"fixture"
        self.fake.write_text(FAKE)
        self.fake.chmod(0o700)
        auth=self.dir/"login.json"
        auth.write_text("private-fixture-marker")
        auth.chmod(0o600)
        mockenv=patch.dict(os.environ,{"BENCH_CODEX_AUTH_FILE":str(auth),"CODEX_BIN":str(self.fake),"AGY_BIN":str(self.fake)})
        mockenv.start()
        self.addCleanup(mockenv.stop)

    def test_plan_is_free_and_counts_pairs(self):
        with patch.object(providers,"client",side_effect=AssertionError),patch.object(cli,"check_system",side_effect=AssertionError):
            buf=io.StringIO()
            with contextlib.redirect_stdout(buf):
                self.assertEqual(cli.main(["plan","--model","codex:demo","--model","agy:demo-medium"]),0)
        plan=json.loads(buf.getvalue())
        self.assertEqual((plan["calls"],len(plan["entries"])),(8,8))
        self.assertEqual(len({(x["key"],x["label"]) for x in plan["entries"]}),8)

    def test_input_validation(self):
        for argv in [["run"],["run","--model","agy:demo-high"],["plan","-j","0"],
                     ["plan","--task","unsupported"],["plan","--model","codex:a","--model","codex:a"]]:
            with contextlib.redirect_stderr(io.StringIO()),self.assertRaises(SystemExit):
                cli.parse(argv)
        with self.assertRaises(ValueError):
            cli.new_output(cli.parse(["grade","raft-kv",str(self.dir),"--out",str(self.out)]))

    def test_clients_use_real_isolation_and_judge_replay(self):
        def stub(key,dest,plan):
            self.assertEqual(file_tree(dest/"submission"),read(dest/"files.json"))
            self.assertEqual(plan,fingerprint(key))
            write(dest/"grade.json",{"passed":True,"level":4,"checks":{"stub":True}})
            return {"status":"AC","points":4}

        with patch.object(cli,"check_system",return_value={}),patch.object(cli,"judge",side_effect=stub):
            self.assertEqual(cli.main(["run","--task","raft-kv","--model","codex:demo",
                                       "--model","agy:demo-medium","--out",str(self.out)]),0)
            meta=read(self.out/"scores.json")
            times = sorted(r["ms"] for r in meta["entries"])
            self.assertEqual([row["penaltyMs"] for row in meta["standings"]],times)
            self.assertEqual([row["rank"] for row in meta["standings"]],[1,1 if times[0]==times[1] else 2])
            jobs=[self.out/f"job-0{i}" for i in (1,2)]
            req=[read(j/"request.json") for j in jobs]
            self.assertNotEqual(req[0]["profileHash"],req[1]["profileHash"])
            self.assertEqual(req[0]["promptHash"],req[1]["promptHash"])
            self.assertTrue(req[1]["emptyHistory"])
            self.assertEqual([read(j/"attempt.json")["identity"] for j in jobs],["unreported","matched"])
            for f in self.out.rglob("*"):
                if f.is_file():
                    self.assertNotIn(b"private-fixture-marker",f.read_bytes())
            with patch.object(providers,"client",side_effect=AssertionError):
                self.assertEqual(cli.main(["replay",str(self.out),"--out",str(self.dir/"replay")]),0)
                self.assertEqual(meta["standings"],read(self.dir/"replay/scores.json")["standings"])
                (jobs[0]/"submission"/"TASK.md").write_text("altered")
                self.assertEqual(cli.main(["replay",str(self.out),"--out",str(self.dir/"changed")]),2)
                self.assertEqual(read(self.dir/"changed/scores.json")["entries"][0]["status"],"INVALID")

    def test_official_bank_is_fresh_and_dispatches_identical_inputs(self):
        import lan_board
        bank = cli.ten
        board = self.dir/"board"
        self.fake.write_text(FAKE.replace(" && test -f BOUNDS.md", ""))
        def grade(key, dest, task):
            handout = bank.frozen(key)
            request = read(dest/"request.json")
            self.assertEqual(request["archive"], handout["starterSha256"])
            self.assertEqual(request["promptHash"], handout["promptHash"])
            self.assertEqual(task, bank.inputs(key))
            self.assertNotIn("ten_tasks.json", read(dest/"files.json"))
            return {"status":"AC","points":bank.ALL[key]}
        board.mkdir()
        for name, digest in [("stale","abc"), ("unversioned",None)]:
            write(board/(name+".json"), dict(bankSha256=digest, now=1, finished=True,
                entries=[dict(id=name,key="B",label=name,model=name,provider="opencode",ms=1,status="AC")]))
        def results():
            return lan_board.public_scores(lan_board.DEFAULT,board)
        self.assertEqual(list(results()["tasks"]), list(bank.ALL))
        self.assertEqual(results()["standings"], [])
        with patch.object(cli,"check_system",return_value={}), patch.object(bank,"BOARD",board), \
                patch.object(cli,"judge",side_effect=grade):
            code = cli.main(["run","--suite","ten","--board","--model","codex:demo",
                             "--model","agy:demo-medium","--out",str(self.out)])
        self.assertEqual(code,0)
        self.assertEqual([r["ac"] for r in results()["standings"]],[10,10])
        self.assertEqual(len(results()["entries"]),20)
        self.assertEqual({r["provider"] for r in results()["entries"]},{"codex","agy"})
        archived = read(self.out/"plan.json")
        archived.pop("bankSha256")
        write(self.out/"plan.json",archived)
        with self.assertRaisesRegex(ValueError,"正式题库"):
            cli.make_plan(cli.parse(["replay",str(self.out)]))

    def test_invalid_identity_is_not_zero(self):
        self.fake.write_text(FAKE.replace("demo-medium","unexpected-medium"))
        with patch.object(cli,"check_system",return_value={}),patch.object(cli,"judge",side_effect=AssertionError):
            rc=cli.main(["run","--task","ledger-audit","--model","agy:demo-medium","--out",str(self.out)])
        self.assertEqual(rc,2)
        result=read(self.out/"scores.json")
        self.assertEqual(result["entries"][0]["status"],"INVALID")
        self.assertIsNone(result["standings"][0]["rank"])
        self.assertFalse((self.out/"job-01/submission").exists())

    def test_grader_failure_not_a_candidate_failure(self):
        (self.dir/"submission").mkdir()
        write(self.dir/"files.json",{})
        with patch("engine.subprocess.run") as command:
            command.return_value.returncode=2
            command.return_value.stderr="fixture environment unavailable"
            with self.assertRaises(RuntimeError):
                judge("raft-kv",self.dir,fingerprint("raft-kv"))

    def test_raw_points_do_not_override_cross_task_ac(self):
        plan={"mode":"run","tasks":{"ledger-audit":{}}}
        entries=[{"label":"codex:a","key":"ledger-audit","status":"FAIL","points":3,"id":"job-01"},
                 {"label":"agy:b","key":"ledger-audit","status":"AC","points":3,"id":"job-02"}]
        render(self.dir,plan,entries,True)
        order=read(self.dir/"scores.json")["standings"]
        self.assertEqual([(r["label"],r["ac"]) for r in order],[("agy:b",1),("codex:a",0)])

    def test_live_ranks_use_only_accepted_elapsed_milliseconds(self):
        plan={"mode":"run","tasks":{"ledger-audit":{},"raft-kv":{}}}
        entries=[]
        groups=[
            ("a",("AC",1001),("JUDGE",100)),
            ("b",("AC",1000),("FAIL",50000)),
            ("c",("INVALID",800),("AC",1000)),
            ("d",("AC",8000),("AC",5000)),
            ("e",("WAIT",0),("JUDGE",350)),
            ("f",("FAIL",1),("WAIT",0)),
        ]
        for label,first,second in groups:
            for key,(status,ms) in zip(plan["tasks"],[first,second]):
                entries.append(dict(label=label,key=key,status=status,ms=ms,id=f"job-{len(entries):02d}"))
        render(self.dir,plan,entries)
        order=read(self.dir/"scores.json")["standings"]
        self.assertEqual([(r["label"],r["rank"],r["penaltyMs"]) for r in order],
                         [("d",1,13000),("b",2,1000),("c",2,1000),("a",4,1001),("f",5,0),("e",None,0)])
        self.assertEqual(order[2]["invalid"],1)
        self.assertIn("暂列",(self.dir/"index.html").read_text())


if __name__=="__main__":
    unittest.main()
