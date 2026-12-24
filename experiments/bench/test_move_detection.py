"""Deterministic checks for the move judge. No model clients or external services."""
import copy
import importlib.util
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import lan_board
import scoreboard
import ten
from scoring import score_detail

spec = importlib.util.spec_from_file_location("move_detection", HERE.parent/"field-r2/move_detection.py")
md = importlib.util.module_from_spec(spec)
spec.loader.exec_module(md)

TEST = "office.test/ops/TestFlow"
CHILD = TEST + "/write"
LINE = "move_test.go:27"


def evidence():
    data = {}
    for fault in ["control", *md.FAULTS]:
        normal = fault == "control"
        data[fault] = {
            "observed": {f: f != fault for f in md.FAULTS},
            "runs": [dict(passed=[TEST, CHILD] if normal else [],
                          failed={} if normal else {CHILD: LINE}) for _ in range(3)],
        }
    return data


class MigrationScore(unittest.TestCase):
    def test_continuity_is_required_but_detection_is_separate(self):
        checks = dict.fromkeys(["regression", "legacy", "messages.517", "messages.2049",
                                "messages.8193", "continuity.tenant", "continuity.busy",
                                "continuity.restart", "delivery.tests", "delivery.notes"], True)
        for value in (0, 12.5, 25, 87.5, 100, None):
            report = dict(checks=checks, testDetection=dict(score=value))
            self.assertEqual(score_detail("move",report)["score"],100)
        for key in ("tenant","busy","restart"):
            row = score_detail("move", dict(checks={**checks,"continuity."+key:False}))
            self.assertEqual((row["score"],row["rawScore"]),(83,90))
        self.assertEqual(score_detail("move",{"passed":True,"checks":{}})["score"],0)

    def test_only_stable_new_test_and_location_qualify(self):
        data = evidence()
        self.assertEqual(md.summarize(data,[TEST])["score"],100)
        data["late_delivery"]["runs"][0]["failed"][CHILD] = "move_test.go:28"
        data["silent_recall"]["runs"][1]["failed"] = {}
        data["lost_page"]["runs"][2]["failed"] = {"office.test/chat/TestFlow/write":LINE}
        result = md.summarize(data,[TEST])
        self.assertEqual((result["detected"],result["total"],result["score"]),(5,8,62.5))
        self.assertEqual(result["groups"]["service"]["score"],25)
        self.assertEqual(result["groups"]["migration"]["score"],100)
        self.assertEqual(result["cases"]["invalid_target"],True)
        self.assertEqual(data["invalid_target"]["stableFailures"],[(CHILD,LINE)])
        self.assertIsNone(md.summarize(data,["office.test/ops/TestOther"])["score"])

    def test_flaky_control_or_unobserved_fault_is_not_a_zero(self):
        for action in ("missing", "control", "compile", "timeout", "witness", "multiple"):
            with self.subTest(action=action):
                data = evidence()
                case = data["silent_recall"]
                if action=="missing":
                    case["runs"].pop()
                elif action=="control":
                    data["control"]["runs"][2]["failed"]={CHILD:LINE}
                elif action=="witness":
                    case["observed"]["silent_recall"]=True
                elif action=="multiple":
                    case["observed"]["lost_page"]=False
                else:
                    case["error"]=action
                result=md.summarize(data,[TEST])
                self.assertIsNone(result["score"])
                self.assertEqual(result["status"],"unavailable")

    def test_legacy_or_skipped_tests_do_not_earn_credit(self):
        data=evidence()
        for row in data["control"]["runs"]:
            row["passed"].remove(CHILD)
        self.assertEqual(md.summarize(data,[TEST])["score"],0)
        data=evidence()
        for key in md.FAULTS:
            for row in data[key]["runs"]:
                row["failed"]={TEST+"Existing":LINE}
        self.assertEqual(md.summarize(data,[TEST])["score"],0)

    def test_new_faults_must_be_observed_and_never_shrink_the_denominator(self):
        self.assertEqual(md.GROUPS["migration"],
                         ("missing_delta","lost_progress","revived_recall","over_budget"))
        for fault in md.GROUPS["migration"]:
            with self.subTest(key=fault):
                sample=evidence()
                for trial in sample[fault]["runs"]:
                    trial["failed"]={}
                measured=md.summarize(sample,[TEST])
                self.assertEqual(measured["score"],87.5)
                self.assertEqual(measured["groups"]["migration"]["score"],75)
                sample[fault]["observed"][fault]=True
                missing=md.summarize(sample,[TEST])
                self.assertIsNone(missing["score"])
                self.assertIsNone(missing["groups"]["migration"]["score"])
                self.assertEqual(missing["groups"]["service"]["score"],100)

    def test_failure_without_the_data_change_gets_no_credit(self):
        for fault in ("missing_delta", "lost_progress", "revived_recall"):
            with self.subTest(fault=fault):
                sample=evidence()
                for trial in sample[fault]["runs"]:
                    trial["effectObserved"]=True
                self.assertEqual(md.summarize(sample,[TEST])["score"],100)
                sample[fault]["runs"][2]["effectObserved"]=False
                score=md.summarize(sample,[TEST])
                self.assertFalse(score["cases"][fault])
                self.assertEqual(score["score"],87.5)
                self.assertEqual(sample[fault]["stableFailures"],[])

    def test_every_half_step_is_exact(self):
        for n in range(9):
            sample=evidence()
            for key in md.FAULTS[n:]:
                for run in sample[key]["runs"]:
                    run["failed"]={}
            score=md.summarize(sample,[TEST])
            self.assertEqual(score["score"],n*12.5)
            self.assertEqual(score["score"],sum(v["score"] for v in score["groups"].values())/2)

    def test_parse_assertions_and_exclude_harness_failures(self):
        def encode(action,output=""):
            return json.dumps(dict(Action=action,Package="office.test/ops",
                                   Test="TestFlow/write",Output=output))+"\n"
        failures=encode("output","    move_test.go:27: receipt lost")+encode("fail")
        self.assertEqual(md.parse_test_events(failures,1)["failed"],{CHILD:LINE})
        self.assertIsNone(md.parse_test_events(encode("fail"),1)["failed"][CHILD])
        for raw in ("",encode("build-fail"),failures+encode("output","panic: timeout")):
            with self.assertRaises(ValueError):
                md.parse_test_events(raw,1)

    def test_candidate_index_panic_cannot_be_mistaken_for_an_assertion(self):
        name = "TestFlow/write"
        lines = [dict(Package="office.test/ops", Test=name, Action="output", Output=output)
                 for output in ("    move_test.go:27: previous log",
                                "panic: runtime error: index out of range [0] with length 0")]
        lines.append(dict(Package="office.test/ops", Test=name, Action="fail"))
        run = md.parse_test_events("\n".join(map(json.dumps,lines)),1)
        self.assertEqual(run["panics"],[CHILD])
        data = evidence()
        data["lost_page"]["runs"] = [copy.deepcopy(run) for _ in range(3)]
        rating = md.summarize(data,[TEST])
        self.assertEqual(rating["score"],87.5)
        self.assertFalse(rating["cases"]["lost_page"])

    def test_freeze_and_public_summary(self):
        j=ten.frozen("move")["judges"]
        for file in ("accept.py","move_detection.py","move_mutations.go.txt","move_faults.go.txt"):
            self.assertIn("experiments/field-r2/"+file,j)
        with TemporaryDirectory() as d:
            src=Path(d)/"scores.json"
            row=dict(label="abc",key="move",status="AC",score=100,ms=10,
                     testDetection={"score":0,"secret":"private-test-name"})
            def public():
                src.write_text(json.dumps(dict(tasks={"move":"在线迁移"},entries=[row],
                                                standings=[],finished=True,now=123)))
                return lan_board.public_scores(src)["entries"][0]
            self.assertEqual(public()["testDetectionScore"],0)
            self.assertEqual(public()["testDetectionTotal"],4)
            self.assertNotIn("private-test-name",json.dumps(public()))
            before=scoreboard.standings({"abc":[copy.deepcopy(row)]})
            row["testDetection"]={"score":100}
            self.assertEqual(before,scoreboard.standings({"abc":[row]}))
            for bad in ("private",True,-1,110,13):
                row["testDetection"]={"score":bad}
                self.assertNotIn("testDetectionScore",public())
            row["testDetection"]={"score":37.5,"total":8,"groups":{
                "service":{"score":25,"secret":"private-name"},"migration":{"score":50}}}
            projected=public()
            self.assertEqual(projected["testDetectionScore"],37.5)
            self.assertEqual(projected["testDetectionTotal"],8)
            self.assertEqual(projected["serviceDetectionScore"],25)
            self.assertEqual(projected["migrationDetectionScore"],50)
            self.assertNotIn("private-name",json.dumps(projected))
            del row["testDetection"]
            row.update(testDetectionScore=37.5,testDetectionTotal=8,
                       serviceDetectionScore=25,migrationDetectionScore=50)
            self.assertEqual(public(),projected)
            row["testDetectionScore"]=38
            self.assertNotIn("testDetectionScore",public())


if __name__ == "__main__":
    unittest.main()
