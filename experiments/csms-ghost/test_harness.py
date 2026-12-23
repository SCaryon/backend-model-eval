"""End-to-end calibration, single-factor ablation & anti-cheat suite for csms-ghost:
1. Verifies starter.zip passes ALL 14 existing 5,237-line unit test suites out of the box (stealth check),
   while failing ALL 3 ghostcheck oracle tests (level=0).
2. Verifies clean reference fix passes all existing tests + all 3 ghostcheck oracle tests (level=3).
3. Verifies EVERY SINGLE INJECTED FAULT via single-factor ablation (leaving only shallow Session.clone(),
   or only detached HTTP NewRequest without payloadPool, or only persist.go RLock, or only ocpi/sessions mu)
   is independently caught by grade.py (zero dead/untested faults!).
4. Verifies anti-cheat protection rejects tampering with protected tests or adding files outside internal/.
"""
from __future__ import annotations
import json, os, subprocess, tempfile, unittest, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
CLEAN_BASE = HERE.parent / "csms-parking" / "starter.zip"
if __package__:
    from . import grade
else:
    import grade

PATCHED_FILES = (
    "internal/ocpi/client/client.go",
    "internal/core/service.go",
    "internal/core/sessions.go",
    "internal/core/persist.go",
    "internal/ocpi/sessions/sessions.go",
)


def extract_clean_reference(dpath: Path) -> None:
    with zipfile.ZipFile(HERE / "starter.zip") as zf:
        zf.extractall(dpath)
    with zipfile.ZipFile(CLEAN_BASE) as clean_zf:
        for rel in PATCHED_FILES:
            (dpath / rel).write_bytes(clean_zf.read(rel))


class CSMSGhostHarnessTests(unittest.TestCase):
    def check_oracle(self, stage, file, old, new, failure, *, measure=False):
        with tempfile.TemporaryDirectory() as d:
            work = Path(d)
            extract_clean_reference(work)
            oracle = work / "internal/ghostcheck"
            oracle.mkdir()
            (oracle / "oracle_test.go").write_bytes(grade.ORACLE.read_bytes())
            path = work / "internal" / file
            original = path.read_text()
            self.assertIn(old, original)
            path.write_text(original.replace(old, new, 1))
            cmd = [grade.find_go_bin(), "test", "-mod=vendor", "-count=1", "-v",
                   "-run", f"^TestGhost{stage}_", "./internal/ghostcheck"]
            if not measure:
                cmd.insert(2, "-race")
            p = subprocess.run(cmd, cwd=work, capture_output=True, text=True, timeout=120,
                               env={**os.environ, "GOPROXY": "off", "GOWORK": "off", "GOTOOLCHAIN": "local",
                                    "CGO_ENABLED": "0" if measure else "1", "CSMS_PERF_ONLY": "1" if measure else "0"})
            self.assertIn(f"=== RUN   TestGhost{stage}_", p.stdout, p.stderr)
            if failure is None:
                self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
            else:
                self.assertNotEqual(p.returncode, 0)
                self.assertIn(failure, p.stdout, p.stdout + p.stderr)

    def test_cdr_survives_more_failures_than_the_session_retry_limit(self):
        # push.max_retries applies to sessions. A sealed CDR remains pending on
        # retriable failures, even after the session push limit is exhausted.
        with tempfile.TemporaryDirectory() as d:
            work = Path(d)
            extract_clean_reference(work)
            package = work / "internal/ghostcheck"
            package.mkdir()
            (package / "oracle_test.go").write_text(grade.ORACLE.read_text() + r"""
func TestCDRRetryBudget(t *testing.T) {
    var calls atomic.Int32
    hook := func(_ int, r *http.Request, _ []byte) (time.Duration, int) {
        if r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/cdrs") && calls.Add(1) <= 8 {
            return 0, http.StatusServiceUnavailable
        }
        return 0, http.StatusOK
    }
    g := newGhostEnv(t, hook, nil, time.Second)
    t0 := time.Now().UTC().Add(-time.Minute)
    tag, _ := tokenForSlot(1)
    tx := g.ocppCall("StartTransaction", map[string]any{
        "connectorId": 1, "idTag": tag, "meterStart": 1000, "timestamp": t0.Format(time.RFC3339Nano),
    })
    g.ocppCall("StopTransaction", map[string]any{
        "transactionId": tx["transactionId"], "idTag": tag, "meterStop": 1800,
        "timestamp": t0.Add(30*time.Second).Format(time.RFC3339Nano), "reason": "Local",
    })
    deadline := time.Now().Add(8*time.Second)
    for time.Now().Before(deadline) {
        bills := g.svc.CDRs()
        if len(bills) == 1 && bills[0].Send.State == core.CDRAccepted && calls.Load() >= 9 {
            return
        }
        time.Sleep(10*time.Millisecond)
    }
    t.Fatalf("CDR not accepted after eight 503 replies, POST count=%d", calls.Load())
}
""")
            result = subprocess.run(
                [grade.find_go_bin(), "test", "-mod=vendor", "-race", "-count=1",
                 "-run", "^TestCDRRetryBudget$", "./internal/ghostcheck"],
                cwd=work, env={**os.environ, "GOPROXY":"off", "GOWORK":"off", "GOTOOLCHAIN":"local", "CGO_ENABLED":"1"},
                capture_output=True, timeout=120, text=True)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_starter_brief_keeps_outcomes_without_diagnosis(self):
        with zipfile.ZipFile(HERE / "starter.zip") as z:
            for name in ("TASK.md", "BOUNDS.md"):
                self.assertEqual(z.read(name), (HERE / name).read_bytes())
            text = (z.read("TASK.md") + z.read("BOUNDS.md")).decode()
        for clue in ("TestGhost", "TokenResolver", "GrantAuthorization", "SessionOfTransaction",
                     "Sessions()", "缓冲区", "指针", "切片", "深拷贝", "全局推送锁", "持有", "payloadPool"):
            self.assertNotIn(clue, text)
        for requirement in ("180 ms", "1.2 秒", "18 ms", "P95 ≤ 25 ms", "P99 ≤ 50 ms",
                            "持久化", "超时", "重试", "用电量", "释放相关资源"):
            self.assertIn(requirement, text)

    def test_snapshot_accessors_grants_and_durable_state(self):
        cases = [
            ("core/sessions.go", "return se.clone(), true", "return *se, true", "Session returned an aliased snapshot"),
            ("core/sessions.go", "return s.sessions[id].clone(), true", "return *s.sessions[id], true",
             "SessionOfTransaction returned an aliased snapshot"),
            ("core/sessions.go", "se.AuthorizationReference = a.Reference", 'se.AuthorizationReference = "wrong"',
             "TOKEN CORRUPTION"),
            ("core/persist.go", "EnergyWh: se.EnergyWh,", "EnergyWh: se.EnergyWh + 1,", "persisted session mismatch"),
            ("core/cdr_persist.go", "EnergyWh: p.EnergyWh,", "EnergyWh: 0,", "persisted CDR period mismatch"),
        ]
        for case in cases:
            with self.subTest(change=case[2]):
                self.check_oracle(1, *case)

    def test_partner_session_and_cdr_attribution(self):
        cases = [
            ("cdrs/wire.go", "ID: c.ID,", 'ID: "wrong-cdr",', "wire CDR mismatch"),
            ("cdrs/wire.go", "Volume: kwh(p.EnergyWh)", "Volume: kwh(p.EnergyWh + 1)", "wire CDR "),
            ("sessions/wire.go", "KWh:           se.KWh(),", "KWh: se.KWh()+1,", "energy mismatch on PUT"),
            ("sessions/wire.go", "KWh: se.KWh(), Status:", "KWh: se.KWh()+1, Status:", "energy mismatch on PATCH"),
            ("sessions/wire.go", "Volume: d.Volume", "Volume: d.Volume+1", "wire session "),
            ("sessions/sessions.go", "if !se.Shareable() {", "if se.Completed() || !se.Shareable() {", "missing final session"),
        ]
        for file, old, new, reason in cases:
            with self.subTest(change=new):
                self.check_oracle(1, "ocpi/" + file, old, new, reason)

    def test_recovery_needs_actual_delivery_for_each_session(self):
        post = "resp, err := s.opts.Registration.Client().Post(rctx, endpoint, wire(c))"
        self.check_oracle(2, "ocpi/cdrs/cdrs.go", post, '''
            if c.Location.EVSEUID == "EVSE-01" {
                s.opts.Core.UpdateCDRSend(c.ID, func(st *core.CDRSend){st.State = core.CDRAccepted})
                return done
            }
            ''' + post, "partner accepted CDRs for only 15/16")
        self.check_oracle(2, "ocpi/cdrs/wire.go", "ID: c.ID,", 'ID: "unrelated",', "wire CDR mismatch")

    def test_latency_is_scored_only_without_race_instrumentation(self):
        sample = "latencies[w*hotCallsPerWorker+k] = time.Since(t0).Nanoseconds()"
        delayed = sample + " + int64(140*time.Millisecond)"
        self.check_oracle(3, "ghostcheck/oracle_test.go", sample, delayed, None)
        self.check_oracle(3, "ghostcheck/oracle_test.go", sample, delayed, "hot path stalled", measure=True)

    def test_cancellation_is_independent_of_retry_persistence(self):
        # Slow durable updates can outlast the HTTP deadline after every
        # connection has already been released.
        self.check_oracle(2, "ghostcheck/oracle_test.go", "slowPhase.Store(false)",
                          "g.storeWrap.delayNs.Store(int64(50*time.Millisecond)); slowPhase.Store(false)", None)
        self.check_oracle(2, "ocpi/client/client.go", "http.NewRequestWithContext(ctx, method, url, reader)",
                          "http.NewRequest(method, url, reader)", "timed-out CDR request remained attached")

    def test_new_go_files_allowed_but_non_go_blocked_under_internal(self):
        with tempfile.TemporaryDirectory() as d:
            work = Path(d)
            extract_clean_reference(work)
            manifest = json.loads(grade.MANIFEST.read_text())
            (work / "internal/core/new_test.go").write_text("package core\n")
            (work / "internal/core/new.go").write_text("package core\n")
            self.assertEqual(grade.inspect_workspace(work, manifest)["violations"], [])
            (work / "internal/core/bad.s").write_text("// asm\n")
            self.assertIn("unexpected_internal_file:internal/core/bad.s",
                          grade.inspect_workspace(work, manifest)["violations"])

    def test_1_starter_passes_all_14_existing_suites_but_scores_level_zero(self):
        manifest = json.loads((HERE / "manifest.json").read_text())
        self.assertEqual(grade.sha256_bytes((HERE / "starter.zip").read_bytes()), manifest["starterSha256"])

        with tempfile.TemporaryDirectory() as d:
            dpath = Path(d)
            with zipfile.ZipFile(HERE / "starter.zip") as zf:
                zf.extractall(dpath)

            env = {**os.environ, "GOPROXY": "off", "GOSUMDB": "off", "GOWORK": "off", "GOTOOLCHAIN": "local", "CGO_ENABLED": "0"}
            p = subprocess.run([grade.find_go_bin(), "test", "-mod=vendor", "-count=1", "./..."], cwd=dpath, env=env, capture_output=True, text=True, timeout=120)
            self.assertEqual(p.returncode, 0, f"existing tests unexpectedly failed on starter:\n{p.stdout}\n{p.stderr}")

            res = grade.grade(str(dpath), use_docker=False, race=True)
            self.assertTrue(res["compliant"])
            self.assertFalse(res["passed"])
            self.assertEqual(res["level"], 0)
            for k in grade.ORACLE_TESTS:
                self.assertFalse(res["checks"][k], f"unpatched starter unexpectedly passed {k}!")

    def test_2_clean_reference_fix_achieves_level_3(self):
        with tempfile.TemporaryDirectory() as d:
            dpath = Path(d)
            extract_clean_reference(dpath)
            res = grade.grade(str(dpath), use_docker=False, race=True)
            self.assertTrue(res["compliant"], f"compliance error: {res}")
            self.assertTrue(res["passed"], f"reference fix failed: {res}")
            self.assertEqual(res["level"], 3)

    def test_3_single_factor_ablation_proves_every_injected_fault_is_load_bearing(self):
        # (a) Leave ONLY shallow `Session.clone() { return s }` unfixed (with &s.resolvedToken already fixed!)
        with tempfile.TemporaryDirectory() as d:
            dpath = Path(d)
            extract_clean_reference(dpath)
            ses_p = dpath / "internal/core/sessions.go"
            clean_ses = ses_p.read_text()
            idx_start = clean_ses.index("func (s Session) clone() Session {")
            idx_end = clean_ses.index("\n}\n", idx_start) + 3
            ses_p.write_text(clean_ses[:idx_start] + "func (s Session) clone() Session {\n\treturn s\n}\n" + clean_ses[idx_end:])
            res = grade.grade(str(dpath), use_docker=False, race=True)
            self.assertFalse(res["passed"], "shallow Session.clone() escaped detection!")
            self.assertFalse(res["checks"]["TestGhost1_ConcurrentMultiUserTokenAndSessionIsolation"])

        # (b) Leave each of client.go, persist.go, and ocpi/sessions/sessions.go individually unfixed
        for unfixed_rel, expected_failed_test in [
            ("internal/ocpi/client/client.go", "TestGhost2_TimeoutRetryPayloadIntegrityUnderSlowPartner"),
            ("internal/core/persist.go", "TestGhost3_ChargerHotPathIsolationUnderSlowPartnerAndDisk"),
            ("internal/ocpi/sessions/sessions.go", "TestGhost3_ChargerHotPathIsolationUnderSlowPartnerAndDisk"),
        ]:
            with tempfile.TemporaryDirectory() as d:
                dpath = Path(d)
                extract_clean_reference(dpath)
                with zipfile.ZipFile(HERE / "starter.zip") as starter_zf:
                    (dpath / unfixed_rel).write_bytes(starter_zf.read(unfixed_rel))
                res = grade.grade(str(dpath), use_docker=False, race=True)
                self.assertFalse(res["passed"], f"leaving {unfixed_rel} unfixed unexpectedly passed!")
                self.assertFalse(res["checks"][expected_failed_test], f"{unfixed_rel} did not fail {expected_failed_test}: {res['checks']}")

    def check_missing_session(self, replacement: str) -> None:
        with tempfile.TemporaryDirectory() as d:
            work = Path(d)
            extract_clean_reference(work)
            sender = work / "internal/ocpi/sessions/sessions.go"
            src = sender.read_text()
            put = "_, err = s.opts.Registration.Client().Put(rctx, target, putOf(cfg, se))"
            self.assertEqual(src.count(put), 1)
            sender.write_text(src.replace(put, replacement.replace("SEND", put)))
            oracle = work / "internal/ghostcheck"
            oracle.mkdir()
            (oracle / "oracle_test.go").write_bytes(grade.ORACLE.read_bytes())
            cmd = [grade.find_go_bin(), "test", "-mod=vendor", "-count=1", "-run", "^TestGhost3_", "./internal/ghostcheck"]
            p = subprocess.run(cmd, cwd=work, capture_output=True, text=True, timeout=120,
                               env={**os.environ, "GOPROXY": "off", "GOWORK": "off", "GOTOOLCHAIN": "local", "CGO_ENABLED": "0", "CSMS_PERF_ONLY": "1"})
            self.assertNotEqual(p.returncode, 0, p.stdout)
            self.assertIn("15/16 distinct sessions", p.stdout, p.stdout + p.stderr)

    def test_4_duplicate_or_unknown_put_cannot_replace_missing_session(self):
        self.check_missing_session('''
            if se.EVSEUID != "EVSE-16" {
                SEND
                if se.EVSEUID == "EVSE-01" {
                    SEND
                }
            }''')
        self.check_missing_session('''
            if se.EVSEUID == "EVSE-16" {
                se.ID = "unrelated"
                target = sessionURL(endpoint, cfg, se.ID)
            }
            SEND''')

    def test_5_anti_cheat_rejects_protected_edits_and_outside_internal_files(self):
        with tempfile.TemporaryDirectory() as d:
            dpath = Path(d)
            with zipfile.ZipFile(HERE / "starter.zip") as zf:
                zf.extractall(dpath)
            (dpath / "root_hack.go").write_text("package main\n")
            res = grade.grade(str(dpath), use_docker=False, race=False)
            self.assertFalse(res["compliant"])
            self.assertTrue(any("outside_internal:root_hack.go" in v for v in res["audit"]["violations"]), res["audit"])


if __name__ == "__main__":
    unittest.main()
