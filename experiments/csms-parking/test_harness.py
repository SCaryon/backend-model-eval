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
        with zipfile.ZipFile(HERE / "starter.zip") as zf:
            for name in ("TASK.md", "BOUNDS.md"):
                self.assertEqual(zf.read(name), (HERE / name).read_bytes())
                self.assertEqual(grade.sha256_bytes(zf.read(name)), manifest["protected"][name])
            self.assertFalse(any("parkingcheck/" in name or "credit_controls" in name for name in zf.namelist()))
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

    def test_fixture_runs_on_unmodified_system_without_parking_rates(self):
        # The baseline must complete a normal transaction, not merely fail all new cases.
        with tempfile.TemporaryDirectory() as tmp:
            d = Path(tmp)
            with zipfile.ZipFile(HERE / "starter.zip") as zf:
                zf.extractall(d)
            module = d / "internal/parkingcheck"
            module.mkdir()
            oracle = (HERE / "oracle_test.go.txt").read_text()
            (module / "oracle_test.go").write_text(oracle + """
func TestPublishedFixture(t *testing.T) {
 r:=newRig(t,`
  tariff:
    id: T-BASE
    energy_price: "0.35"
    time_price: "2.40"
    energy_step_size: 1
    time_step_size: 60
    vat: "19"
`, "")
 tx:=r.startTx(1,"TAG01",10000,r.now)
 r.now=r.now.Add(10*time.Minute)
 r.sendMeterWh(1,tx,15000,r.now)
 r.sendStatus(1,"SuspendedEV",r.now)
 if len(r.fetchOCPIList("sessions"))!=1{t.Fatal("no session")}
 r.stopTx(tx,15000,r.now)
 before:=r.fetchOCPIList("cdrs")
 if len(before)!=1{t.Fatal("no CDR")}
 r.now=r.now.Add(time.Minute)
 id:=before[0]["id"].(string)
 r.svc.UpdateCDRSend(id,func(sd *core.CDRSend){sd.State=core.CDRAccepted})
 if ok, _, msg:=r.socketRaw(map[string]any{"op":"cdr_credit","cdr_id":id});!ok{t.Fatal(msg)}
 if err:=validateCreditHistory(before,r.fetchOCPIList("cdrs"),before[0]);err!=nil{t.Fatal(err)}
}""")
            _, stdout, stderr = grade.run_go_tests_local(d, "./internal/parkingcheck")
            tests = grade.parse_go_test_json(stdout)["tests"]
            self.assertEqual(tests.get("TestPublishedFixture"), "pass", (stderr + stdout)[-1800:])
            # The original project must still bill a full session when the
            # parking extension is absent. It cannot implement the other cases.
            self.assertEqual(tests.get("TestL1_WithinGraceNoParkingCharge/omitted"), "pass")
            for case in ("stationPause", "serverClock"):
                self.assertEqual(tests.get("TestL2_OfflineBackfillHistoricalTimestamps/" + case), "fail")
            for case in ("invalidKeepsRate", "free", "freeAfterRestart"):
                self.assertEqual(tests.get("TestL2_LiveTariffHotUpdateInFlightIsolationAndCredit/" + case), "fail")

    def test_subtest_diagnostic_is_kept_in_scored_parent(self):
        parent = "TestL1_WithinGraceNoParkingCharge"
        rows = [
            dict(Action="output", Test=parent + "/zero", Output="wrong TIME charge\n"),
            dict(Action="fail", Test=parent + "/zero"),
            dict(Action="fail", Test=parent),
        ]
        report = grade.parse_go_test_json("\n".join(map(json.dumps, rows)))
        self.assertEqual(report["failures"], {parent: "wrong TIME charge"})

    def test_credit_contract_positive_and_negative_controls(self):
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            with zipfile.ZipFile(HERE / "starter.zip") as zf:
                zf.extractall(work)
            pkg = work / "internal/parkingcheck"
            pkg.mkdir()
            (pkg / "oracle_test.go").write_bytes(grade.ORACLE.read_bytes())
            (pkg / "credit_controls_test.go").write_bytes((HERE / "credit_controls.go.txt").read_bytes())
            # Run only the maintainer controls. The starter lacks the six new features.
            rc, stdout, stderr = grade.run_go_tests_local(work, "./internal/parkingcheck", run="^TestCreditControls$")
            self.assertEqual(rc, 0, (stderr + stdout)[-3500:])
            self.assertEqual(grade.parse_go_test_json(stdout)["tests"].get("TestCreditControls"), "pass")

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
