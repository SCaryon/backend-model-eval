"""Offline rehearsal. Credentials, the real agy executable and real review folders are never used."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).parent))
import rounds
import handout


STUB = r'''#!/bin/sh
set -eu
case "$*" in
  *"conversations list"*) echo 'No saved conversations found.'; exit 0 ;;
  *"login --status"*) exit 0 ;;
esac
test -f prompt.txt && test -f starter/TASK.md && test -f judge/experiments/bench/scoring.py && test ! -e decision.json
while test "$1" != "--log-file"; do shift; done
printf 'enabling terminal sandbox\nConversation using project ID: fixture-review\n' > "$2"
echo '{"init":{"model":"gemini-fixture-high"}}'
echo '{"step_update":{"tool_name":"read_file","state":"DONE","tool_info":{"parameters":{"Path":"prompt.txt"}}}}'
echo '{"step_update":{"tool_name":"read_file","state":"DONE","tool_info":{"parameters":{"Path":"starter/TASK.md"}}}}'
echo '{"step_update":{"tool_name":"read_file","state":"DONE","tool_info":{"parameters":{"Path":"judge/experiments/bench/scoring.py"}}}}'
echo '{"result":{"status":"SUCCESS","response":"fixture only","model":"gemini-fixture-high"}}'
'''


class RoundTests(unittest.TestCase):
    def test_original_repo_and_ticket_are_the_only_task_inputs(self):
        with tempfile.TemporaryDirectory() as tmp:
            source=Path(tmp)/"repo"
            source.mkdir()
            ticket=Path(tmp)/"ticket.md"
            ticket.write_text("请清掉误报，保留真正的未读。")
            (source/"README.md").write_text("原项目文档")
            (source/"service.go").write_text("package service\n")
            record=handout.baseline(source,ticket)
            files={p.name:p.read_bytes() for p in source.iterdir()}
            files["TASK.md"]=ticket.read_bytes()
            handout.verify(files,record,"")
            for path in ("TASK.md","README.md","service.go","internal/help.md","tests/regression.go"):
                with self.subTest(path=path), self.assertRaises(ValueError):
                    handout.verify({**files,path:files.get(path,b"")+b"\nextra"},record,"")
            with self.assertRaises(ValueError):
                handout.verify(files,record,"请阅读 README.md。")
            with self.assertRaises(ValueError):
                handout.verify({"TASK.md":files["TASK.md"]},record,"")
            with self.assertRaises(ValueError):
                handout.verify(files,None,"")

    def test_send_exact_prompt_to_review(self):
        from registry import ALL
        for key in ALL:
            with self.subTest(key=key):
                task=rounds.frozen(key)
                files=rounds.archive_files(rounds.ROOT/task["archive"],task["starterSha256"])
                prompt=handout.full_prompt(key,files["TASK.md"],task["promptHash"])
                self.assertIn(files["TASK.md"].strip(),prompt)
                with self.assertRaises(ValueError):
                    handout.full_prompt(key,files["TASK.md"]+b"extra",task["promptHash"])

    def test_same_ticket_cannot_mask_new_hints_in_trial_repository(self):
        import zipfile
        from registry import Policy
        with tempfile.TemporaryDirectory() as t:
            root=Path(t)
            source=root/"repo"
            source.mkdir()
            ticket=root/"issue.md"
            ticket.write_text("删掉未读消息后，请清掉误报。")
            (source/"README.md").write_text("操作说明")
            record=handout.baseline(source,ticket)
            key="review-fixture"
            archive=root/"starter.zip"
            def pack(readme):
                with zipfile.ZipFile(archive,"w") as z:
                    z.writestr("TASK.md",ticket.read_bytes())
                    z.writestr("README.md",readme)
                return dict(archive=str(archive),starterSha256=rounds.sha(archive.read_bytes()),judges={})
            with patch.dict(rounds.CANDIDATES,{key:dict(handout=record)}), \
                    patch.dict(rounds.POLICIES,{key:Policy(1)}),patch.object(rounds,"frozen") as frozen:
                frozen.return_value=pack("操作说明")
                data,_=rounds.material(key,final=True)
                self.assertTrue(data["prompt.txt"].endswith(ticket.read_bytes()))
                rounds.POLICIES[key]=Policy(1,"另外看看某个实现。")
                with self.assertRaisesRegex(ValueError,"追加提示"):
                    rounds.material(key)
                rounds.POLICIES[key]=Policy(1)
                frozen.return_value=pack("操作说明\n重点排查某个函数。")
                with self.assertRaisesRegex(ValueError,"与原仓库不一致"):
                    rounds.material(key)

    def test_no_review_evidence_is_assumed(self):
        with tempfile.TemporaryDirectory() as t,patch.object(rounds,"BASE",Path(t)):
            with self.assertRaises(ValueError):
                rounds.check('raft-kv')

    def test_missing_read_evidence_is_preserved_but_not_accepted(self):
        rounds.BASE.mkdir(mode=0o700,parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(dir=rounds.BASE) as t,patch.object(rounds,"BASE",Path(t)):
            fake=Path(t)/"fixture"
            fake.write_text("\n".join(l for l in STUB.splitlines() if '"Path":"prompt.txt"' not in l)+"\n")
            fake.chmod(0o700)
            folder=rounds.prepare('raft-kv')
            p=subprocess.run(["node",Path(__file__).with_name("agy.mjs"),folder,"gemini-fixture-high"],
                             env=dict(os.environ, AGY_BIN=str(fake)),timeout=40,capture_output=True)
            self.assertNotEqual(p.returncode,0)
            self.assertIn("fixture only",(folder/"returned.md").read_text())
            self.assertNotIn("prompt.txt",rounds.read(folder/"completion.json")["read"])
            self.assertFalse((folder/"agy.json").exists())

    def test_independence_coverage_and_change(self):
        rounds.BASE.mkdir(mode=0o700,parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(dir=rounds.BASE) as t,patch.object(rounds,"BASE",Path(t)):
            fake=Path(t)/"fixture"
            fake.write_text(STUB)
            fake.chmod(0o700)
            for n in range(3):
                folder=rounds.prepare('raft-kv')
                manifest=rounds.read(folder/"manifest.json")
                self.assertIn("prompt.txt",manifest["files"])
                self.assertFalse(any("reference" in k or "decision.json" in k or "/.git/" in k
                                     for k in manifest["files"]))
                subprocess.run(["node",Path(__file__).with_name("agy.mjs"),folder,"gemini-fixture-high"],
                               env=dict(os.environ, AGY_BIN=str(fake)),timeout=40,check=True)
                for role in rounds.FIELDS:
                    (folder/(role+".md")).write_text("fixture "+role)
                record=dict(version=manifest["version"],open=[],changes=[],regressions=["offline fixture"],
                            passed=True,sessions={role:role+str(n) for role in rounds.FIELDS})
                rounds.write(folder/"decision.json",record)
                if n<2:
                    with self.assertRaises(ValueError):
                        rounds.check("raft-kv")
            self.assertEqual(rounds.check("raft-kv"),3)
            for delta in (dict(open=["remaining"]),dict(passed=False),dict(version="stale"),
                          dict(sessions=dict(record["sessions"], build="build0"))):
                rounds.write(folder/"decision.json",{**record,**delta})
                with self.assertRaises(ValueError):
                    rounds.check("raft-kv")
            rounds.write(folder/"decision.json",record)
            (folder/"agy.md").write_text("changed")
            with self.assertRaises(ValueError):
                rounds.check("raft-kv")


if __name__=="__main__":
    unittest.main()
