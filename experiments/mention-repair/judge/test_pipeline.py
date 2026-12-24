"""Contract and handout checks, with no Docker or model calls."""
from pathlib import Path
import tempfile
import unittest
from zipfile import ZipFile
from grade import stage, InvalidDelivery
from prepare import pack, ROOT, CACHE
from variants import materialize, FAULTS
from checks import GROUPS


class TestIntake(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp=tempfile.TemporaryDirectory(dir=CACHE)
        cls.base=Path(cls.tmp.name)
        pack(cls.base/"bundle")
        cls.tree=cls.base/"handout"
        with ZipFile(cls.base/"bundle/starter.zip") as z:
            if z.testzip() is not None:
                raise AssertionError("invalid zip")
            z.extractall(cls.tree)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_no_judge_or_history(self):
        entries={p.name for p in self.tree.iterdir()}
        self.assertEqual(entries,{"cmd","internal","db","vendor","server","go.mod","go.sum","README.md","TASK.md"})
        self.assertEqual((self.tree/"TASK.md").read_bytes(),(ROOT/"starter/TASK.md").read_bytes())
        self.assertFalse(list(self.tree.rglob("*.py")))
        self.assertFalse(list(self.tree.rglob(".git")))
        self.assertFalse(list(self.tree.rglob("AGENTS.md")))

    def test_protected_and_added_files(self):
        original=self.tree/"TASK.md"
        saved=original.read_bytes()
        try:
            original.write_bytes(saved+b"\n")
            with self.assertRaises(InvalidDelivery):
                stage(self.tree,self.base/"bad")
        finally:
            original.write_bytes(saved)
        test=self.tree/"internal/project/extra_test.go"
        test.write_text("package project\n")
        try:
            stage(self.tree,self.base/"ok")
            self.assertTrue((self.base/"ok/internal/project/extra_test.go").is_file())
        finally:
            test.unlink()

    def test_local_binary_is_never_run(self):
        import shutil
        local=shutil.copytree(self.tree,self.base/"with-build")
        for name in ["inbox",".DS_Store",".git/config"]:
            file=local/name
            file.parent.mkdir(exist_ok=True)
            file.write_bytes(b"local only")
        stage(local,self.base/"filtered")
        self.assertFalse((self.base/"filtered/inbox").exists())
        self.assertFalse((self.base/"filtered/.git").exists())
        self.assertFalse((self.base/"filtered/.DS_Store").exists())

    def test_submission_protocol(self):
        from lab import CandidatePipe
        from unittest.mock import Mock
        pipe=object.__new__(CandidatePipe)
        pipe.send=Mock()
        for reply in ("not-json",'{"error":"failed"}','{"rooms":null}',"3"):
            pipe.receive=Mock(return_value=reply)
            with self.assertRaises(AssertionError):
                pipe.request(dict(op="sidebar",member="amy"))
        pipe.receive=Mock(return_value='{"rooms":[]}')
        self.assertEqual(pipe.request(dict(op="sidebar",member="amy")),{"rooms":[]})
        pipe.receive=Mock(side_effect=RuntimeError("closed"))
        pipe.p=Mock()
        pipe.p.wait.return_value=2
        with self.assertRaises(AssertionError):
            pipe.request(dict(op="sidebar"))
        pipe.p.wait.return_value=125
        with self.assertRaises(RuntimeError):
            pipe.request(dict(op="sidebar"))

    def test_control_coverage(self):
        for name,(_,_,_,group) in FAULTS.items():
            self.assertIn(group,GROUPS)
            materialize(self.base/name,name)

    def test_reference_overlay(self):
        for p in (ROOT/"reference").rglob("*.go"):
            self.assertTrue((self.tree/p.relative_to(ROOT/"reference")).is_file())


if __name__=="__main__":
    unittest.main()
