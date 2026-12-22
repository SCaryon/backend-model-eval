"""Run the split controls in a scratch directory, preserving archived scores."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


class SplitJudgeTests(unittest.TestCase):
    def test_reference_rollouts_and_faults(self):
        # The original maintainer entry point also generates starters, patches
        # and reports. Keep those products and the Go cache out of the repo.
        with tempfile.TemporaryDirectory() as tmp:
            script = """
import judge, make
make.OUT = judge.OUT = make.LAB / 'output'
make.PROJECTS = judge.PROJECTS = {'split': make.PROJECTS['split']}
judge.FAULTS = {'split': judge.FAULTS['split']}
make.prepare(make.LAB)
judge.acceptance(make.LAB)
"""
            subprocess.run(
                [sys.executable, "-B", "-c", script], cwd=Path(__file__).resolve().parent,
                env={**os.environ, "TRIAL": tmp}, check=True,
            )
            rows = json.loads((Path(tmp) / "output/observations.json").read_text())["split"]
        versions = [r for r in rows if r["group"] == "matrix"]
        self.assertEqual(len(versions), 24)
        self.assertTrue(all(r["verdict"] == "pass" for r in versions))
        for group, role in (("ignore-replay-items", "orders"), ("ignore-replay-items", "stock"),
                            ("change-replay-kind", "dispatch"), ("accept-future", "orders")):
            with self.subTest(group=group, role=role):
                tested = [r for r in rows if r["group"] == group and r["build"] == {role: group}]
                self.assertEqual([r["verdict"] for r in tested], ["reject"])


if __name__ == "__main__":
    unittest.main()
