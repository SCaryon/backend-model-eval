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
from engine import read, write, file_tree, judge, fingerprint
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
        with patch.object(cli,"client",side_effect=AssertionError),patch.object(cli,"check_system",side_effect=AssertionError):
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
            self.assertEqual([row["rank"] for row in meta["standings"]],[1,1])
            jobs=[self.out/f"job-0{i}" for i in (1,2)]
            req=[read(j/"request.json") for j in jobs]
            self.assertNotEqual(req[0]["profileHash"],req[1]["profileHash"])
            self.assertEqual(req[0]["promptHash"],req[1]["promptHash"])
            self.assertTrue(req[1]["emptyHistory"])
            self.assertEqual([read(j/"attempt.json")["identity"] for j in jobs],["unreported","matched"])
            for f in self.out.rglob("*"):
                if f.is_file():
                    self.assertNotIn(b"private-fixture-marker",f.read_bytes())
            with patch.object(cli,"client",side_effect=AssertionError):
                self.assertEqual(cli.main(["replay",str(self.out),"--out",str(self.dir/"replay")]),0)
                (jobs[0]/"submission"/"TASK.md").write_text("altered")
                self.assertEqual(cli.main(["replay",str(self.out),"--out",str(self.dir/"changed")]),2)
                self.assertEqual(read(self.dir/"changed/scores.json")["entries"][0]["status"],"INVALID")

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


if __name__=="__main__":
    unittest.main()
