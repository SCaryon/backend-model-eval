"""Offline release gates. No credentials or external requests."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cli
import package
from engine import file_tree, read, write
from ten_archive import split_protection
from judging import judge
from registry import ALL, CONTROLS, POLICIES
import ten


class ReleaseTests(unittest.TestCase):
    def test_split_notes_preserve_instructions_protocol_and_original_tests(self):
        with tempfile.TemporaryDirectory() as folder:
            starter, submitted = [Path(folder) / n for n in ("starter", "submitted")]
            for root in [starter, submitted]:
                (root / "docs").mkdir(parents=True)
                (root / "README.md").write_bytes(b"original")
                (root / "docs/contract.md").write_bytes(b"protocol")
                (root / "old_test.go").write_bytes(b"tests")
            frozen = file_tree(starter)
            def audit():
                return split_protection(frozen,file_tree(submitted),starter,submitted)
            self.assertEqual(audit(),([],{}))
            doc = submitted/"README.md"
            for body in [b"rewrite",b"originalmore",b"original\n ",b"original\n\x00",b"original\n\xff"]:
                doc.write_bytes(body)
                self.assertEqual(audit(),(["README.md"],{}))
            doc.unlink()
            self.assertEqual(audit(),(["README.md"],{}))
            doc.write_bytes(b"original\nRun tests")
            changed, notes = audit()
            self.assertEqual(changed,[])
            self.assertEqual(notes["README.md"]["bytes"],len(b"\nRun tests"))
            (submitted/"docs/contract.md").write_bytes(b"protocol\nchanged")
            (submitted/"old_test.go").unlink()
            self.assertEqual(set(audit()[0]),{"docs/contract.md","old_test.go"})
            self.assertEqual(doc.read_bytes(),b"original\nRun tests")
        plan=cli.make_plan(cli.parse(["plan","--task","split"]))
        self.assertIn("experiments/field-r2/verify_delivery.py",plan["launcher"])

    def test_official_selection_and_legacy_suite_names(self):
        keys = ["csms-ghost", "lsm-quant", "raft-kv", "csms-parking", "coupon-chaos", "split", "move"]
        self.assertEqual(list(ALL), keys)
        self.assertEqual(list(CONTROLS), keys[:3])
        for suite in ("core", "all", "three", "seven", "four", "ten"):
            with self.subTest(suite=suite):
                plan = cli.make_plan(cli.parse(["plan", "--model", "codex:demo", "--suite", suite]))
                expected = keys if suite in ("all", "seven", "ten") else keys[:3]
                self.assertEqual(list(plan["tasks"]), expected)
                self.assertEqual(plan["calls"], len(expected))

    def test_board_only_controls_publication(self):
        args = ["run", "--suite", "all", "--model", "codex:demo", "--model", "agy:demo-medium",
                "--model", "opencode:bailian/qwen4-max"]
        normal = cli.make_plan(cli.parse(args))
        public = cli.make_plan(cli.parse(args + ["--board"]))
        self.assertTrue(public.pop("board"))
        self.assertEqual(public, normal)
        self.assertEqual(normal["calls"], 3 * len(ALL))
        self.assertIn("experiments/bench/ledger_review.py", normal["launcher"])

    def test_offline_exports_only_include_active_handouts(self):
        members = dict(package.files())
        self.assertEqual({name for name in members if name.endswith(".zip")},
                         {ten.frozen(k)["archive"] for k in ALL})
        catalog = read(members["experiments/bench/official/catalog.json"])
        self.assertEqual({row["key"] for row in catalog["profiles"]},
                         {key for key in ALL if POLICIES[key].adapter == "ten_archive.py"})
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder) / "starters.zip"
            package.handouts(target)
            with zipfile.ZipFile(target) as z:
                self.assertEqual(z.namelist(), [key + ".zip" for key in ALL])

    def test_replay_rejects_missing_extra_and_changed_dependencies(self):
        args = ["run", "--suite", "all", "--model", "codex:demo"]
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
        key = "raft-kv"
        self.assertEqual(POLICIES[key].review, "ledger_review")
        with tempfile.TemporaryDirectory() as folder:
            dest = Path(folder)
            with zipfile.ZipFile(ten.ROOT/ten.frozen(key)["archive"]) as z:
                z.extractall(dest/"submission")
            write(dest/"files.json", file_tree(dest/"submission"))
            first = dict(passed=False, level=0, checks={"compliance":False})
            from scoring import acceptance_requirements
            final = dict(passed=True, level=4, checks=dict.fromkeys(acceptance_requirements(key),True))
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
