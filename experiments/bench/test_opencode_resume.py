"""Synthetic streams only. The optional integration uses the real, networkless OpenCode client."""
import io
import base64
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cli
from engine import file_tree, read, sha
import opencode_meter as m
import opencode_runner as oc
import ten
from test_opencode import fixture, USAGE, SECRET

DOUBAO = "opencode:ark-agent/doubao-seed-2.1-pro"
BILLED = "opencode:ark/doubao-seed-2-1-pro-260915"
SESSION = "ses_private_fixture"
MODEL = "doubao-seed-2-1-pro-260915"


def cut(tool=None, model=MODEL, usage=USAGE, partial=False, reasoning_only=False):
    data = fixture(model, tool, usage).getvalue()
    lines = []
    for line in data.splitlines():
        if not line or line == b"data: [DONE]":
            continue
        packet = json.loads(line[6:])
        for choice in packet["choices"]:
            if choice["finish_reason"]:
                choice["finish_reason"] = "length"
            if partial and "tool_calls" in choice["delta"]:
                choice["delta"]["tool_calls"][0]["function"]["arguments"] = '{"filePath":"/work/cut.txt","content":"half'
            if reasoning_only:
                choice["delta"].pop("content", None)
        lines.append(b"data: "+json.dumps(packet).encode()+b"\n\n")
    return io.BytesIO(b"".join(lines)+b"data: [DONE]\n\n")


def step(meter, response, reason, session=SESSION):
    sink = io.BytesIO()
    with patch.object(m, "api", return_value=response):
        row = meter.forward(dict(model=meter.p["requested"], stream=True, messages=[]), sink)
    meter.event(dict(type="step_finish", sessionID=session, part={"reason": reason}))
    return row, sink.getvalue()


class ResumeTests(unittest.TestCase):
    def test_resume_keeps_model_session_and_combined_metering(self):
        for label in (DOUBAO, BILLED):
            with self.subTest(label=label):
                meter = m.Meter(m.profile(label, None, None, [1, 0, 1] if label==BILLED else None))
                row, raw = step(meter, cut(), "length")
                self.assertEqual(row["finish"], "length")
                self.assertTrue(raw.endswith(b"data: [DONE]\n\nEND\n"))
                self.assertFalse(meter.completed)
                self.assertEqual(meter.end_turn(), SESSION)
                step(meter, fixture(MODEL), "stop")
                self.assertIsNone(meter.end_turn())
                summary = meter.summary()
                self.assertTrue(summary["completed"] and summary["meteringComplete"])
                self.assertEqual(summary["sessionHash"], sha(SESSION.encode()))
                self.assertEqual((summary["requests"], summary["continuations"]), (2, 1))
                self.assertEqual(summary["usage"]["output_tokens"], 2 * USAGE["completion_tokens"])
                for private in (SECRET, SESSION):
                    self.assertNotIn(private, json.dumps([summary, meter.records]))
        self.assertNotIn("maxContinuations", m.profile("opencode:bailian/qwen4-max",None,None))

    def test_truncated_tools_are_not_dispatched_or_added_to_reasoning_history(self):
        tool = ("write", {"filePath":"/work/cut.txt", "content":"must not be written"})
        for partial in (True, False):
            with self.subTest(partial=partial):
                meter = m.Meter(m.profile(DOUBAO,None,None))
                row, raw = step(meter, cut(tool,partial=partial), "length")
                self.assertTrue(row["discardedToolCalls"])
                self.assertNotIn(b"tool_calls", raw)
                self.assertNotIn(b"cut.txt", raw)
                self.assertIn(b"length", raw)
                self.assertEqual(meter.history,{})
                self.assertEqual(meter.end_turn(),SESSION)
                _, raw = step(meter,fixture(MODEL,tool),"tool-calls")
                self.assertIn(b"cut.txt",raw)
                self.assertEqual(meter.history["call_write"], SECRET)

    def test_only_verified_session_may_resume_and_finish(self):
        for bad in (None, "bad-id", "ses_wrong\nEND"):
            meter = m.Meter(m.profile(DOUBAO,None,None))
            step(meter,cut(),"length",bad)
            with self.assertRaisesRegex(RuntimeError,"incomplete-session"):
                meter.end_turn()
        meter = m.Meter(m.profile(DOUBAO,None,None))
        step(meter,cut(),"length")
        meter.end_turn()
        with self.assertRaisesRegex(RuntimeError,"session-changed"):
            step(meter,fixture(MODEL),"stop","ses_other")
        meter = m.Meter(m.profile(DOUBAO,None,None))
        step(meter,cut(),"length")
        meter.end_turn()
        step(meter,fixture(MODEL),"stop",None)
        with self.assertRaisesRegex(RuntimeError,"incomplete-session"):
            meter.end_turn()
        for response, why in ((cut(model="different-model"), "model-mismatch"),
                              (cut(model=""), "unconfirmed-model"),
                              (cut(usage=None), "incomplete-metering"),
                              (io.BytesIO(cut().getvalue().split(b"data: [DONE]")[0]),"incomplete-metering")):
            meter = m.Meter(m.profile(DOUBAO,None,None))
            with self.assertRaisesRegex(RuntimeError,why):
                step(meter,response,"length")
            self.assertEqual(meter.continuations,0)

    def test_no_replay_or_unbounded_continuation(self):
        meter = m.Meter(m.profile(DOUBAO,1,None))
        step(meter,cut(),"length")
        with self.assertRaisesRegex(RuntimeError,"request-limit"):
            meter.end_turn()
        self.assertEqual(len(meter.records),1)
        meter = m.Meter(m.profile(DOUBAO,None,None))
        for turn in range(m.DOUBAO_CONTINUATIONS):
            step(meter,cut(),"length")
            self.assertEqual(meter.end_turn(),SESSION)
        step(meter,cut(),"length")
        with self.assertRaisesRegex(RuntimeError,"output-limit"):
            meter.end_turn()
        self.assertFalse(meter.summary()["completed"])
        self.assertEqual(meter.summary()["continuations"],m.DOUBAO_CONTINUATIONS)
        self.assertEqual(meter.summary()["requests"],m.DOUBAO_CONTINUATIONS+1)

    def test_non_length_termination_cannot_request_an_extra_turn(self):
        for marker in ("content_filter","unknown"):
            meter=m.Meter(m.profile(DOUBAO,None,None))
            raw=fixture(MODEL).getvalue().replace(b'"stop"',json.dumps(marker).encode())
            step(meter,io.BytesIO(raw),marker)
            with self.assertRaisesRegex(RuntimeError,"incomplete-session"):
                meter.end_turn()
            self.assertEqual(meter.continuations,0)
        meter=m.Meter(m.profile(DOUBAO,None,None))
        step(meter,cut(),"length")
        meter.end_turn()
        with self.assertRaisesRegex(RuntimeError,"incomplete-session"):
            meter.end_turn()

    @unittest.skipUnless(os.getenv("BENCH_TEST_DOCKER")=="1","offline Docker integration")
    def test_one_graded_delivery_and_one_board_cell_after_recovery(self):
        with tempfile.TemporaryDirectory() as tmp:
            out=Path(tmp)/"result"
            board=Path(tmp)/"board"
            # An intentionally incomplete solution should receive a real FAIL
            # after the final stop, never an INVALID for the earlier length.
            replies=[cut(reasoning_only=True),
                     fixture(MODEL,("write",dict(filePath="/work/internal/audit/extra.go",
                                                 content="package audit\n"))),
                     fixture(MODEL)]
            with patch.object(m,"api",side_effect=replies) as calls, patch.object(oc,"verify_models"), \
                    patch.object(m,"credential",side_effect=AssertionError),patch.object(ten,"BOARD",board):
                code=cli.main(["run","--task","ledger-audit","--model",DOUBAO,"--board","--out",str(out)])
            self.assertEqual(code,1)
            self.assertEqual(calls.call_count,3)
            job=out/"job-01"
            self.assertEqual(read(out/"plan.json")["calls"],1)
            self.assertEqual(len(list(out.glob("job-*"))),1)
            self.assertFalse(read(job/"grade.json")["passed"])
            attempt=read(job/"attempt.json")
            self.assertTrue(attempt["usable"])
            self.assertEqual(attempt["continuations"],1)
            self.assertEqual(attempt["eventsHash"],sha((job/"events.jsonl").read_bytes()))
            public,=board.glob("*.json")
            row,=read(public)["entries"]
            self.assertEqual((row["status"],row["ms"]),("FAIL",attempt["elapsedMs"]))
            self.assertNotIn("continuations",row)
            self.assertNotIn(SECRET,public.read_text())

    def test_draft_requires_a_changed_regular_workspace(self):
        with tempfile.TemporaryDirectory() as tmp:
            work=Path(tmp)/"work"
            dest=Path(tmp)/"job"
            work.mkdir()
            dest.mkdir()
            (work/"TASK.md").write_text("test")
            initial=file_tree(work)
            self.assertFalse(oc.save_workspace(work,dest,initial))
            (work/"link").symlink_to(work/"TASK.md")
            with self.assertRaises(ValueError):
                oc.save_workspace(work,dest,initial)
            self.assertEqual(list(dest.iterdir()),[])
            (work/"link").unlink()
            (work/"saved.go").write_text("package audit\n")
            self.assertTrue(oc.save_workspace(work,dest,initial))
            self.assertEqual(read(dest/"draft-files.json"),file_tree(dest/"draft"))
            self.assertFalse((dest/"submission").exists())

    @unittest.skipUnless(os.getenv("BENCH_TEST_DOCKER")=="1","offline Docker integration")
    def test_triple_length_keeps_only_confirmed_writes_after_cleanup(self):
        with tempfile.TemporaryDirectory() as tmp:
            out=Path(tmp)/"result"
            board=Path(tmp)/"board"
            complete=("write",dict(filePath="/work/internal/audit/saved.go",content="package audit\n"))
            cancelled=("write",dict(filePath="/work/cut.txt",content="unconfirmed"))
            requests=[]
            def mock(channel,body):
                requests.append(json.loads(body))
                n=len(requests)
                if n==1:
                    return fixture(MODEL,complete)
                if n>2:
                    message=json.dumps(requests[-1]["messages"][-1],ensure_ascii=False)
                    self.assertIn(oc.RESUME_PROMPT,message)
                    self.assertIn("拆成多次",message)
                    self.assertNotIn("unconfirmed",json.dumps(requests[-1]["messages"]))
                return cut(cancelled,partial=n==3)
            with patch.object(m,"api",side_effect=mock), patch.object(oc,"verify_models"), \
                    patch.object(m,"credential",side_effect=AssertionError),patch.object(ten,"BOARD",board), \
                    patch.object(cli,"judge",side_effect=AssertionError) as judge:
                code=cli.main(["run","--task","ledger-audit","--model",DOUBAO,"--board","--out",str(out)])
                judge.assert_not_called()
            self.assertEqual((code,len(requests)),(2,4))
            job=out/"job-01"
            a=read(job/"attempt.json")
            self.assertTrue(a["draftSaved"])
            self.assertFalse(a["usable"] or a["completed"])
            self.assertIn("output-limit",a["failures"])
            self.assertEqual(a["continuations"],2)
            self.assertEqual((job/"draft/internal/audit/saved.go").read_text(),"package audit\n")
            self.assertEqual(read(job/"draft-files.json"),file_tree(job/"draft"))
            for name in ("submission","files.json","grade.json","draft/cut.txt"):
                self.assertFalse((job/name).exists())
            public,=board.glob("*.json")
            row,=read(public)["entries"]
            self.assertEqual(row.get("reason"),"output-limit")
            self.assertNotIn("draft",public.read_text())
            self.assertNotIn("saved.go",public.read_text())
            self.assertEqual(read(out/"scores.json")["standings"][0]["counted"],0)

    def test_limit_is_charged_to_same_attempt(self):
        meter = m.Meter(m.profile(BILLED,None,0.012,[0,0,1]))
        with patch.object(m,"api",side_effect=AssertionError):
            with self.assertRaisesRegex(RuntimeError,"budget-limit"):
                meter.forward(dict(model=MODEL,stream=True,messages=[]), io.BytesIO())
        self.assertEqual(meter.records,[])
        meter = m.Meter(m.profile(BILLED,None,0.01229,[0,0,1]))
        step(meter,cut(),"length")
        self.assertEqual(meter.end_turn(),SESSION)
        with patch.object(m,"api",side_effect=AssertionError):
            with self.assertRaisesRegex(RuntimeError,"budget-limit"):
                meter.forward(dict(model=MODEL,stream=True,messages=[]),io.BytesIO())
        self.assertEqual(len(meter.records),1)

    def test_elapsed_time_is_not_reset_at_turn_boundary(self):
        spec = cli.make_plan(cli.parse(["plan","--model",DOUBAO,"--task","ledger-audit"]))["opencode"][DOUBAO]
        client = dict(binary="cli",relay="relay",rg="rg")
        versions = dict(opencode="cli",relay="relay",rg="rg")
        clock = MagicMock()
        clock.monotonic.return_value = 0
        def wire(kind, payload):
            return json.dumps({kind: base64.b64encode(json.dumps(payload).encode()).decode()}).encode()
        def stream():
            yield wire("request",dict(model=spec["requested"],stream=True,messages=[]))
            yield wire("event",dict(type="step_finish",sessionID=SESSION,part={"reason":"length"}))
            clock.monotonic.return_value = oc.TIME_LIMIT
            yield b'{"turn_end":true}'
        proc = MagicMock()
        proc.stdin, proc.stdout = io.BytesIO(), stream()
        proc.poll.return_value = 0
        proc.__enter__.return_value = proc
        with tempfile.TemporaryDirectory() as tmp, patch.object(oc,"time",clock), \
                patch.object(oc,"binaries",return_value=versions), \
                patch.object(oc.subprocess,"Popen",return_value=proc) as launched, \
                patch.object(m,"api",return_value=cut()) as calls:
            work=Path(tmp)/"work"
            dest=Path(tmp)/"attempt"
            work.mkdir()
            dest.mkdir()
            (work/"TASK.md").write_text("Offline fixture")
            a=oc.answer(work,"Offline fixture",dest,"ledger-audit","dummy",spec,client)
            self.assertTrue(a["timeout"])
            self.assertFalse(a["usable"])
            self.assertEqual(a["continuations"],0)
            self.assertNotIn(SESSION.encode(),proc.stdin.getvalue())
            self.assertEqual(calls.call_count,1)
            launched.assert_called_once()

    @unittest.skipUnless(os.getenv("BENCH_TEST_DOCKER")=="1","offline Docker integration")
    def test_actual_opencode_recovers_only_inside_original_container(self):
        spec=cli.make_plan(cli.parse(["plan","--model",DOUBAO,"--task","ledger-audit"]))["opencode"][DOUBAO]
        with patch.object(oc,"verify_models"), patch.object(m,"credential",side_effect=AssertionError):
            client=oc.check([spec])
        for case in ("recover","limit","normal"):
            with self.subTest(case=case), tempfile.TemporaryDirectory() as tmp:
                work=Path(tmp)/"work"
                dest=Path(tmp)/"attempt"
                work.mkdir()
                dest.mkdir()
                (work/"TASK.md").write_text("Offline fixture")
                bodies=[]
                def mock(channel,body):
                    self.assertEqual(channel,"ark-agent")
                    req=json.loads(body)
                    self.assertEqual(req["model"],spec["requested"])
                    self.assertEqual(req["reasoning_effort"],"high")
                    self.assertNotIn("max_tokens",req)
                    self.assertNotIn("max_completion_tokens",req)
                    bodies.append(req)
                    n=len(bodies)
                    if case=="limit":
                        self.assertLessEqual(n,m.DOUBAO_CONTINUATIONS+1)
                        return cut(reasoning_only=True)
                    if n==1:
                        return fixture(MODEL,("write",{"filePath":"/work/before.txt","content":"earlier-change"}))
                    if case=="normal":
                        self.assertEqual(n,2)
                        return fixture(MODEL)
                    if n==2:
                        return cut(("write",{"filePath":"/work/cut.txt","content":"unconfirmed"}))
                    if n==3:
                        self.assertIn(oc.RESUME_PROMPT,json.dumps(req["messages"][-1],ensure_ascii=False))
                        self.assertIn("earlier-change",json.dumps(req["messages"]))
                        self.assertNotIn("unconfirmed",json.dumps(req["messages"]))
                        return fixture(MODEL,("read",{"filePath":"/work/before.txt"}))
                    if n==4:
                        self.assertIn("earlier-change",json.dumps(req["messages"][-1]))
                        return fixture(MODEL,("write",{"filePath":"/work/after.txt","content":"continued"}))
                    self.assertEqual(n,5)
                    return fixture(MODEL)
                with patch.object(m,"api",side_effect=mock),patch.object(m,"credential",side_effect=AssertionError):
                    a=oc.answer(work,"Offline fixture",dest,"ledger-audit","fixture",spec,client)
                events=[json.loads(l) for l in (dest/"events.jsonl").read_bytes().splitlines()]
                expected={"recover":1,"limit":m.DOUBAO_CONTINUATIONS,"normal":0}[case]
                self.assertEqual(a["continuations"],expected)
                self.assertEqual(a["continuationPromptHash"],sha(oc.RESUME_PROMPT.encode()))
                self.assertEqual(sum(e["type"]=="continuation" for e in events),expected)
                self.assertEqual(a["requests"],len(bodies))
                self.assertEqual(a["usage"]["input_tokens"],len(bodies)*USAGE["prompt_tokens"])
                self.assertEqual(a["identity"],"matched")
                self.assertIsNone(a["estimatedCny"])
                self.assertNotIn(SECRET,(dest/"events.jsonl").read_text())
                self.assertNotIn(oc.RESUME_PROMPT,(dest/"attempt.json").read_text())
                self.assertFalse((work/"cut.txt").exists())
                self.assertFalse((dest/"draft").exists())
                if case=="limit":
                    self.assertFalse(a["usable"])
                    self.assertFalse(a["draftSaved"])
                    self.assertIn("output-limit",a["failures"])
                    self.assertFalse((dest/"submission").exists())
                else:
                    self.assertTrue(a["usable"], a["failures"])
                    self.assertTrue(a["sessionHash"])
                    self.assertEqual((dest/"submission/before.txt").read_text(),"earlier-change")
                    if case=="recover":
                        self.assertEqual(a["tools"],{"write":2,"read":1})
                        self.assertEqual((dest/"submission/after.txt").read_text(),"continued")


if __name__=="__main__":
    unittest.main()
