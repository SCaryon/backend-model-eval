"""Exercise the R2 judge with local synthetic Go builds only (no submissions)."""
import importlib.util
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch
import zipfile

HERE = Path(__file__).resolve().parent


def load(path):
    spec = importlib.util.spec_from_file_location(path.stem, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class MigrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(tmp.cleanup)
        lab = Path(tmp.name)
        # assemble.py also creates its output directory at import time.
        src = lab / "experiments/im-live"
        shutil.copytree(HERE.parent / "im-live", src)
        with patch.dict(os.environ, LAB=str(lab), SCHEMA_DIR=str(src / "public")):
            cls.builder = load(src / "assemble.py")
            cls.judge = load(HERE / "accept.py")
        cached = Path(subprocess.check_output(["go", "env", "GOMODCACHE"], text=True).strip())
        sqlite = cached / "github.com/mattn/go-sqlite3@v1.14.22"
        starter = HERE.parents[1] / "output/聊天记录在线迁移/starter.zip"
        if sqlite.is_dir():
            shutil.copytree(sqlite, lab / "third_party/go-sqlite3")
        elif starter.exists():
            with zipfile.ZipFile(starter) as z:
                z.extractall(lab, [n for n in z.namelist() if n.startswith("third_party/go-sqlite3/")])
        else:
            raise unittest.SkipTest("need the IM starter or go-sqlite3 v1.14.22 in the local module cache")
        cls.builder.materialize("ref")
        for role in cls.judge.ROLES:
            cls.builder.build("ref", role)

    def exercise(self, size=517, rooms=7, **overrides):
        mapping = dict.fromkeys(self.judge.ROLES, "ref")
        return self.judge.exercise({**mapping, **overrides}, size, rooms, strict=True, parallel=True)

    def test_reference_including_multiple_full_pages(self):
        for n, rooms in [(517, 7), (2049, 13), (8193, 23)]:
            with self.subTest(messages=n):
                result = self.exercise(n, rooms)
                self.assertTrue(result["pass"], result.get("failure"))

    def test_wrong_implementations(self):
        page = "views/internal/timeline/page.go"
        job = "ops/internal/admin/job.go"
        cases = [
            ("unscoped", page, "m.owner=? AND m.thread=?", "? IS NOT NULL AND m.thread=?", "history alpha/room-00 before=2"),
            ("short", page, 'if s.Zone == "west" {', 'if s.Zone == "west" { if q.Limit > 8 {return nil, cli.Conflict}', "views.list"),
            ("replay", job, "var dest string", "if q.To == zone {return cli.Conflict}; var dest string", "ops.move"),
        ]
        for name, rel, before, after, failure in cases:
            with self.subTest(case=name):
                root = self.builder.materialize(name)
                path = root / rel
                path.write_text(self.builder.sub(path.read_text(), before, after))
                role = rel.split("/")[0]
                self.builder.build(name, role)
                result = self.exercise(**{role: name})
                self.assertFalse(result["pass"])
                self.assertIn(failure, result["failure"])


if __name__ == "__main__":
    unittest.main()
