"""No model calls. Exercise the real session launch path with local event fixtures."""
import contextlib
import io
import json
import os
from pathlib import Path
import shlex
import shutil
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
        self.assertEqual((plan["calls"],len(plan["entries"])),(6,6))
        self.assertEqual(len({(x["key"],x["label"]) for x in plan["entries"]}),6)

    def test_input_validation(self):
        for argv in [["run"],["run","--model","agy:demo-high"],["plan","-j","0"],
                     ["plan","--task","unsupported"],["plan","--model","codex:a","--model","codex:a"]]:
            with contextlib.redirect_stderr(io.StringIO()),self.assertRaises(SystemExit):
                cli.parse(argv)
        with self.assertRaises(ValueError):
            cli.new_output(cli.parse(["grade","raft-kv",str(self.dir),"--out",str(self.out)]))

    def test_retired_tasks_cannot_be_selected(self):
        for key in ("B", "takeout", "ledger-audit"):
            for action in ("plan", "check", "run", "grade", "selftest", "calibrate"):
                args = [action, key, "."] if action == "grade" else [action, "--task", key]
                if action == "run":
                    args.extend(["--model", "codex:demo"])
                with self.subTest(action=action, key=key), contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
                    cli.parse(args)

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

    def test_denied_command_then_in_workspace_edit_is_one_usable_delivery(self):
        # Use the real launcher, private hooks.json and grader boundary, never a model.
        node_exe = shlex.quote(shutil.which("node") or "node")
        fixture = (
            "\n    " + node_exe + r""" - "$2" <<'JS'
const fs = require('node:fs'), cp = require('node:child_process'), path = require('node:path');
const log = process.argv[2];
const file = path.join(path.dirname(log),'home','.gemini','config','hooks.json');
const hook = JSON.parse(fs.readFileSync(file)).benchmark.PreToolUse[0].hooks[0];
const send = step => console.log(JSON.stringify({event:'step_update',step_update:step}));
function call(line,id,expectDenied) {
  const args = {CommandLine:line,Cwd:process.cwd()};
  const preview = line.length>512?line.slice(0,512)+'…':line;
  const tool = {tool_name:'run_command',step_index:id,tool_info:{parameters:{...args,CommandLine:preview}}};
  send({...tool,state:'ACTIVE'});
  const input = JSON.stringify({hookEventName:'PreToolUse',toolCall:{name:'run_command',args}});
  const reply = JSON.parse(cp.execFileSync('/bin/sh',['-c',hook.command],{input}));
  if ((reply.decision==='deny')!==expectDenied) process.exit(7);
  if (expectDenied) {
    if (!reply.reason) process.exit(8);
    send({...tool,state:'ERROR'});
    return;
  }
  cp.execFileSync('/bin/sh',['-c',line]);
  send({...tool,state:'DONE'});
}
call('ls -la ..; go env GOCACHE',1,true);
call('curl localhost/'.padEnd(522,'x'),2,true);
call('printf continued > verification.txt',3,false);
JS
"""
        )
        anchor = '    echo \'{"event":"result"'
        self.assertEqual(FAKE.count(anchor),1)
        self.fake.write_text(FAKE.replace(anchor,fixture+anchor))
        def confirm(key, dest, plan):
            self.assertEqual((dest/"submission/verification.txt").read_text(),"continued")
            return {"status":"AC","points":4}
        with patch.object(cli,"check_system",return_value={}), patch.object(cli,"judge",side_effect=confirm):
            status = cli.main(["run","--task","raft-kv","--model","agy:demo-medium","--out",str(self.out)])
        job = self.out/"job-01"
        session = read(job/"request.json")["run"]
        for suffix in (".json",".denied.jsonl"):
            self.addCleanup((HERE.parents[1]/".local"/"blocked-commands"/(session+suffix)).unlink,missing_ok=True)
        self.assertEqual(status,0)
        attempt = read(job/"attempt.json")
        self.assertTrue(attempt["usable"])
        self.assertEqual(attempt["isolation"]["deniedTools"],2)
        self.assertTrue(attempt["sealed"])
        self.assertEqual(attempt["alerts"],[])
        self.assertNotIn("ls -la ..", (job/"events.jsonl").read_text())
        self.assertNotIn("curl localhost", (job/"events.jsonl").read_text())
        self.assertEqual(read(self.out/"plan.json")["calls"],1)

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
            return {"status":"AC","points":bank.ALL[key],"score":100}
        board.mkdir()
        for name, digest in [("stale","abc"), ("unversioned",None)]:
            write(board/(name+".json"), dict(bankSha256=digest, now=1, finished=True,
                entries=[dict(id=name,key="split",label=name,model=name,provider="opencode",ms=1,status="AC")]))
        def results():
            return lan_board.public_scores(lan_board.DEFAULT,board)
        self.assertEqual(list(results()["tasks"]), list(bank.ALL))
        self.assertEqual(results()["standings"], [])
        with patch.object(cli,"check_system",return_value={}), patch.object(bank,"BOARD",board), \
                patch.object(cli,"judge",side_effect=grade):
            code = cli.main(["run","--suite","all","--board","--model","codex:demo",
                             "--model","agy:demo-medium","--out",str(self.out)])
        self.assertEqual(code,0)
        self.assertEqual([r["ac"] for r in results()["standings"]],[7,7])
        self.assertEqual(len(results()["entries"]),14)
        self.assertEqual([r["maxScore"] for r in results()["standings"]],[700,700])
        self.assertEqual({r["key"] for r in results()["entries"]}, set(bank.ALL))
        self.assertEqual({r["provider"] for r in results()["entries"]},{"codex","agy"})
        archived = read(self.out/"plan.json")
        archived.pop("bankSha256")
        write(self.out/"plan.json",archived)
        with self.assertRaisesRegex(ValueError,"正式题库"):
            cli.make_plan(cli.parse(["replay",str(self.out)]))

    def test_desktop_agy_update_does_not_change_active_or_queued_jobs(self):
        marker = '    echo \'{"event":"result"'
        source = shlex.quote(str(self.fake))
        trace = self.dir / "pinned-paths"
        # Simulate replacing the installation during the first job. A launcher
        # that reopened the original program would fail on the second one.
        self.fake.write_text(FAKE.replace(marker,
            f'    printf "%s\\n" "$0" >> {shlex.quote(str(trace))}\n'
            f'    printf "#!/bin/sh\\nexit 77\\n" > {source}.new\n'
            f'    chmod 700 {source}.new && mv {source}.new {source}\n'
            '    printf delivered > verification.txt\n' + marker))
        def grade(key, dest, plan):
            self.assertEqual((dest/"submission/verification.txt").read_text(),"delivered")
            self.assertEqual(read(dest/"files.json"),file_tree(dest/"submission"))
            return {"status":"AC","points":4}
        with patch.object(cli,"check_system",return_value={}), patch.object(cli,"judge",side_effect=grade):
            rc=cli.main(["run","--task","lsm-quant","--task","raft-kv","--jobs","1",
                         "--model","agy:demo-medium","--out",str(self.out)])
        self.assertEqual(rc,0)
        paths=trace.read_text().splitlines()
        self.assertEqual(len(paths),2)
        self.assertEqual(paths[0],paths[1])
        self.assertNotEqual(Path(paths[0]),self.fake)
        self.assertFalse(Path(paths[0]).exists())
        self.assertIn("exit 77",self.fake.read_text())
        receipt=read(self.out/"plan.json")["clients"]["agy"]
        self.assertTrue(receipt["pinned"])
        for name in ("job-01","job-02"):
            meta=read(self.out/name/"attempt.json")
            self.assertTrue(meta["sealed"] and meta["usable"])
            self.assertEqual(meta["clientBinary"],dict(before=receipt["binary"],after=receipt["binary"]))

    def test_client_change_is_not_reported_as_model_error(self):
        marker = '    echo \'{"event":"result"'
        self.assertEqual(FAKE.count(marker), 1)
        # Only replace the temporary fixture, never an installed client.
        self.fake.write_text(FAKE.replace(marker,
            '    test "$AGY_CLI_DISABLE_AUTO_UPDATE" = true || exit 8\n'
            '    printf delivered > verification.txt\n'
            '    printf "#!/bin/sh\\nexit 77\\n" > "$0.new"\n'
            '    chmod 500 "$0.new"\n    mv -f "$0.new" "$0"\n'
            + marker))
        with patch.object(cli,"check_system",return_value={}), patch.object(cli,"judge",side_effect=AssertionError):
            rc=cli.main(["run","--task","lsm-quant","--model","agy:demo-medium","--out",str(self.out)])
        self.assertEqual(rc, 2)
        attempt=read(self.out/"job-01/attempt.json")
        self.assertEqual(attempt["identity"], "matched")
        self.assertTrue(attempt["completed"])
        self.assertEqual(attempt["failures"], ["client-binary-changed"])
        self.assertFalse(attempt["usable"])
        self.assertTrue(attempt["sealed"])
        self.assertNotEqual(attempt["clientBinary"]["before"],attempt["clientBinary"]["after"])
        job=self.out/"job-01"
        self.assertEqual((job/"submission/verification.txt").read_text(),"delivered")
        self.assertEqual(read(job/"files.json"),file_tree(job/"submission"))
        self.assertFalse((job/"grade.json").exists())
        with patch.object(cli,"check_system",return_value={}), patch.object(cli,"judge",side_effect=AssertionError):
            self.assertEqual(cli.main(["replay",str(self.out),"--out",str(self.dir/"again")]),2)
        self.assertEqual(read(self.out/"scores.json")["entries"][0]["status"], "INVALID")

    def test_missing_client_after_exit_preserves_completed_codex_delivery(self):
        self.fake.write_text(FAKE.replace('    cat >/dev/null',
            '    cat >/dev/null\n    printf submitted > verification.txt\n    mv "$0" "$0.old"'))
        with patch.object(cli,"check_system",return_value={}), patch.object(cli,"judge",side_effect=AssertionError):
            rc=cli.main(["run","--task","lsm-quant","--model","codex:demo","--out",str(self.out)])
        self.assertEqual(rc,2)
        job=self.out/"job-01"
        meta=read(job/"attempt.json")
        self.assertEqual(meta["failures"],["client-binary-unavailable"])
        self.assertIsNone(meta["clientBinary"]["after"])
        self.assertTrue(meta["sealed"])
        self.assertFalse(meta["usable"])
        self.assertEqual((job/"submission/verification.txt").read_text(),"submitted")
        self.assertEqual(read(job/"files.json"),file_tree(job/"submission"))
        self.assertIsNone(read(self.out/"scores.json")["standings"][0]["rank"])

    def test_completed_command_alert_keeps_private_evidence_only(self):
        # Only emit a synthetic alert. The fixture never executes the command.
        event=json.dumps(dict(type="item.completed",item=dict(
            id="test",type="command_execution",command="ls ..",status="completed",exit_code=0)))
        self.fake.write_text(FAKE.replace('    cat >/dev/null',
            '    cat >/dev/null\n    printf submitted > verification.txt\n    echo '+shlex.quote(event)))
        with patch.object(cli,"check_system",return_value={}),patch.object(cli,"judge",side_effect=AssertionError):
            rc=cli.main(["run","--task","lsm-quant","--model","codex:demo","--out",str(self.out)])
        self.assertEqual(rc,2)
        job=self.out/"job-01"
        attempt=read(job/"attempt.json")
        self.assertTrue(attempt["completed"])
        self.assertEqual(attempt["alerts"],["check-command"])
        self.assertFalse(attempt["usable"] or attempt["sealed"])
        self.assertFalse((job/"submission").exists() or (job/"files.json").exists())
        self.assertIsNone(read(self.out/"scores.json")["standings"][0]["rank"])
        review=job/"review-only"
        self.assertEqual((review/"submission/verification.txt").read_text(),"submitted")
        self.assertEqual(read(review/"files.json"),file_tree(review/"submission"))
        self.assertFalse(review.stat().st_mode & 0o077)
        self.assertFalse((job/"grade.json").exists())
        self.assertNotIn("reviewFilesHash",(self.out/"scores.json").read_text())
        self.assertNotIn("ls ..",(job/"attempt.json").read_text())

    def test_invalid_identity_is_not_zero(self):
        self.fake.write_text(FAKE.replace("demo-medium","unexpected-medium"))
        with patch.object(cli,"check_system",return_value={}),patch.object(cli,"judge",side_effect=AssertionError):
            rc=cli.main(["run","--task","lsm-quant","--model","agy:demo-medium","--out",str(self.out)])
        self.assertEqual(rc,2)
        result=read(self.out/"scores.json")
        self.assertEqual(result["entries"][0]["status"],"INVALID")
        self.assertIsNone(result["standings"][0]["rank"])
        self.assertFalse((self.out/"job-01/submission").exists())
        self.assertFalse(read(self.out/"job-01/attempt.json")["sealed"])

    def test_incomplete_seal_is_never_a_submission(self):
        self.fake.write_text(FAKE.replace('    cat >/dev/null',
            '    cat >/dev/null\n    ln -s TASK.md z-link'))
        with patch.object(cli,"check_system",return_value={}),patch.object(cli,"judge",side_effect=AssertionError):
            rc=cli.main(["run","--task","lsm-quant","--model","codex:demo","--out",str(self.out)])
        self.assertEqual(rc,2)
        job=self.out/"job-01"
        attempt=read(job/"attempt.json")
        self.assertEqual(attempt["failures"],["submission-seal-failed"])
        self.assertFalse(attempt["sealed"] or attempt["usable"])
        self.assertFalse((job/"submission").exists())
        self.assertFalse((job/"files.json").exists())

    def test_grader_failure_not_a_candidate_failure(self):
        import zipfile
        import engine
        with zipfile.ZipFile(engine.task_dir("raft-kv")/"starter.zip") as z:
            z.extractall(self.dir/"submission")
        write(self.dir/"files.json",engine.file_tree(self.dir/"submission"))
        with patch("engine.subprocess.run") as command:
            command.return_value.returncode=2
            command.return_value.stderr="fixture environment unavailable"
            with self.assertRaises(RuntimeError):
                judge("raft-kv",self.dir,fingerprint("raft-kv"))

    def test_raw_points_do_not_override_cross_task_ac(self):
        plan={"mode":"run","tasks":{"lsm-quant":{}}}
        entries=[{"label":"codex:a","key":"lsm-quant","status":"FAIL","points":3,"id":"job-01"},
                 {"label":"agy:b","key":"lsm-quant","status":"AC","points":3,"id":"job-02"}]
        render(self.dir,plan,entries,True)
        order=read(self.dir/"scores.json")["standings"]
        self.assertEqual([(r["label"],r["ac"]) for r in order],[("agy:b",1),("codex:a",0)])

    def test_live_ranks_use_only_accepted_elapsed_milliseconds(self):
        plan={"mode":"run","tasks":{"lsm-quant":{},"raft-kv":{}}}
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
