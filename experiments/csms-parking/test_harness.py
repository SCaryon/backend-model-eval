"""End-to-end verification of the 24k-line csms-parking starter and black-box Go oracle."""
import json, sys, tempfile, unittest, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import grade


class CSMSParkingHarnessTests(unittest.TestCase):
    def test_manifest_and_starter_archive_integrity(self):
        manifest = json.loads((HERE / "manifest.json").read_text())
        self.assertEqual(grade.sha256_bytes((HERE / "starter.zip").read_bytes()), manifest["starterSha256"])
        self.assertEqual(grade.sha256_bytes((HERE / "oracle_test.go.txt").read_bytes()), manifest["oracleSha256"])
        self.assertGreaterEqual(manifest["stats"]["businessGoFiles"], 85)
        self.assertGreaterEqual(manifest["stats"]["businessGoLines"], 20000)
        self.assertEqual(manifest["stats"]["protectedLegacyTestFiles"], 14)

    def test_tampering_with_protected_legacy_test_is_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            dpath = Path(d)
            with zipfile.ZipFile(HERE / "starter.zip") as zf:
                zf.extractall(dpath)
            target = dpath / "internal/ocpp/v16/handler_test.go"
            target.write_text(target.read_text() + "\n// tampered\n")
            res = grade.grade(str(dpath), use_docker=False, race=False)
            self.assertFalse(res["compliant"])
            self.assertFalse(res["passed"])
            self.assertIn("modified_protected:internal/ocpp/v16/handler_test.go", res["audit"]["violations"])

    def test_unmodified_baseline_passes_legacy_and_cleanly_fails_all_new_oracle_checks(self):
        with tempfile.TemporaryDirectory() as d:
            dpath = Path(d)
            with zipfile.ZipFile(HERE / "starter.zip") as zf:
                zf.extractall(dpath)
            res = grade.grade(str(dpath), use_docker=False, race=False)
            self.assertTrue(res["compliant"])
            self.assertTrue(res["checks"]["L0.compliance"])
            self.assertTrue(res["checks"]["L0.legacyAndSelfTests"], f"baseline legacy tests failed: {res}")
            # Oracle must compile cleanly (no build error) and reject unmodified baseline on all 6 feature checks!
            self.assertEqual(res["diagnostics"]["oracleStderr"], "", f"oracle failed to compile: {res['diagnostics']}")
            for name in grade.ORACLE_TESTS:
                self.assertFalse(res["checks"][name], f"unmodified baseline unexpectedly passed {name}")
            self.assertFalse(res["passed"])


if __name__ == "__main__":
    unittest.main()
