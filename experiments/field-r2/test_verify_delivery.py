"""Offline tests for the additional migration delivery review."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import grade
from verify_delivery import appended_docs, verify_migration


class DeliveryTest(unittest.TestCase):
    def test_note_preserves_every_original_byte(self):
        for name in ("README.md", "docs/ops.md"):
            with self.subTest(name=name):
                old = {name: b"original\n"}
                self.assertEqual(appended_docs(old, old), {})
                self.assertEqual(list(appended_docs(old, {name: b"original\n## Run\n"})), [name])
                for bad in ({}, {name: b"original edited\n"}, {name: b"original\n\0binary"},
                            {name: b"original\n\n"}, {name: b"original\n\xff"}):
                    with self.assertRaises(ValueError):
                        appended_docs(old, bad)

    def test_original_code_tests_and_result_are_preserved(self):
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp)
            old = {"README.md": b"v1\n", "docs/ops.md": b"ops\n", "chat/main.go": b"old"}
            submitted = {**old, "docs/ops.md": b"ops\nrunbook", "chat/main.go": b"new",
                         "chat/new_test.go": b"test", "new.md": b"notes"}
            grade.unpack(submitted, src)
            def native(key, folder):
                self.assertEqual(key, "move")
                self.assertEqual(grade.tree(folder), {**submitted, "docs/ops.md": b"ops\n"})
                return {"files": ["chat/main.go", "chat/new_test.go", "new.md"], "accepted": False}
            with patch.object(grade, "readzip", return_value=old), patch.object(grade, "verify", side_effect=native):
                result = verify_migration(src)
            self.assertFalse(result["accepted"])
            self.assertIn("docs/ops.md", result["files"])
            self.assertEqual(grade.tree(src), submitted)

    def test_append_cannot_conceal_other_protected_edits(self):
        old = grade.readzip(grade.SRC / "move.zip")
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp)
            grade.unpack({**old, "README.md": old["README.md"] + b"\nNotes", "dev.py": b"changed"}, src)
            with patch.object(grade, "migration", side_effect=AssertionError("unexpected execution")):
                with self.assertRaisesRegex(ValueError, "dev.py"):
                    verify_migration(src)


if __name__ == "__main__":
    unittest.main()
