"""Offline release gates. No credentials or external requests."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cli
from engine import read, write
from judging import judge
from registry import ALL, POLICIES
import ten


class ReleaseTests(unittest.TestCase):
    def test_board_only_controls_publication(self):
        args = ["run", "--suite", "ten", "--model", "codex:demo", "--model", "agy:demo-medium",
                "--model", "opencode:bailian/qwen4-max"]
        normal = cli.make_plan(cli.parse(args))
        public = cli.make_plan(cli.parse(args + ["--board"]))
        self.assertTrue(public.pop("board"))
        self.assertEqual(public, normal)
        self.assertEqual(normal["calls"], 3 * len(ALL))
        self.assertIn("experiments/bench/ledger_review.py", normal["launcher"])

    def test_replay_rejects_missing_extra_and_changed_dependencies(self):
        args = ["run", "--suite", "ten", "--model", "codex:demo"]
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "plan.json"
            replay = cli.parse(["replay", folder])
            plan = cli.make_plan(cli.parse(args))
            write(path, plan)
            self.assertEqual(cli.make_plan(replay)["calls"], 0)
            for name in ("judging.py", "ledger_review.py", "ten_service.py", "ten_archive.py",
                         "providers.py", "engine.py", "registry.py"):
                key = "experiments/bench/" + name
                for change in ("edit","remove","extra"):
                    with self.subTest(file=name, change=change):
                        altered = dict(plan["launcher"])
                        if change == "edit":
                            altered[key] = "0"*64
                        elif change == "remove":
                            del altered[key]
                        else:
                            altered["unrecognized"] = "0"*64
                        write(path, dict(plan, launcher=altered))
                        with self.assertRaisesRegex(ValueError, "程序摘要不一致"):
                            cli.make_plan(replay)

    def test_local_grade_invokes_registered_review_without_board_or_clock(self):
        key = "ledger-audit"
        self.assertEqual(POLICIES[key].review, "ledger_review")
        with tempfile.TemporaryDirectory() as folder:
            dest = Path(folder)
            (dest/"submission").mkdir()
            write(dest/"files.json", {})
            first = dict(passed=False, tier=0, checks={"compliance":False})
            final = dict(passed=True, tier=4, checks={"compliance":True})
            def launch(*args, **kwargs):
                write(dest/"native.json", first)
                return cli.subprocess.CompletedProcess(args, 1)
            def publish(directory, result):
                self.assertEqual(read(directory/"grade.json"), first)
                write(directory/"grade.json", result)
            with patch("judging.subprocess.run", side_effect=launch), patch("judging.docker_ready"), \
                    patch("ledger_review.review", return_value=final), \
                    patch("ledger_review.publish_review", side_effect=publish):
                result = judge(key, dest, ten.inputs(key))
            self.assertEqual((result["status"], result["points"]), ("AC",4))


if __name__ == "__main__":
    unittest.main()
