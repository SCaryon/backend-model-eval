"""Local provider fixtures. No real credentials or paid calls, even in the Docker smoke test."""
import contextlib
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parent))
import cli
from engine import HERE, read
import opencode_meter as m
import opencode_runner as oc
import ten

LABEL="opencode:bailian/qwen4-max"
REQ=dict(model="qwen4-max",stream=True,messages=[])
USAGE=dict(prompt_tokens=100,completion_tokens=14,total_tokens=114,
           prompt_tokens_details={"cached_tokens":22},completion_tokens_details={"reasoning_tokens":5})
SECRET="private-fixture-marker"


def fixture(model="qwen4-max",tool=None,usage=USAGE):
    packets=[]
    def send(choices,**extra):
        p=dict(id="chatcmpl-local",created=1,model=model,object="chat.completion.chunk",choices=choices,**extra)
        packets.append(b"data: "+json.dumps(p).encode()+b"\n\n")
    def add(delta,reason=None):
        send([dict(index=0,delta=delta,finish_reason=reason)])
    add(dict(role="assistant",reasoning_content=SECRET))
    if tool:
        name,params=tool
        add(dict(tool_calls=[dict(index=0,id="call_"+name,type="function",
                                 function=dict(name=name,arguments=json.dumps(params)))]))
    else:
        add(dict(content=SECRET))
    add({},"tool_calls" if tool else "stop")
    send([],usage=usage)
    return io.BytesIO(b"".join(packets)+b"data: [DONE]\n\n")


class MeterTests(unittest.TestCase):
    def test_rejections_only_publish_known_categories(self):
        for code,body,category in [
            (400,{"type":"authorized_error","message":"token is unusable (1004) "+SECRET},"provider-auth-1004"),
            (400,{"error":{"message":"The product is not activated, "+SECRET}},"provider-activation-required"),
            (400,{"message":SECRET},"provider-http-400"),
            (429,{"message":SECRET},"provider-http-429"),
        ]:
            self.assertEqual(m.rejection(code,json.dumps(body).encode()),category)
        self.assertEqual(m.rejection(400,b"not json"),"provider-http-400")

    def test_explicit_efforts_match_provider_and_board_without_aliasing(self):
        choices={"deepseek-v4.1-flash-1214":"high","kimi-k3.1-pro":"medium",
                 "MiniMax/MiniMax-M4":"medium"}
        args=["plan","--suite","all","--jobs","9","--board"]
        for model,effort in choices.items():
            args.extend(["--model","opencode:bailian/"+model+"@"+effort])
        plan=cli.make_plan(cli.parse(args))
        self.assertEqual((plan["calls"],plan["jobs"]),(21,9))
        for label,spec in plan["opencode"].items():
            model=spec["requested"]
            self.assertEqual(label,"opencode:bailian/"+model)
            self.assertEqual(spec["variant"],choices[model])
            with patch.object(m,"api",return_value=fixture(model)) as api:
                meter=m.Meter(spec)
                meter.forward(dict(REQ,model=model),io.BytesIO())
                payload=json.loads(api.call_args.args[1])
                self.assertEqual((payload["model"],payload["reasoning_effort"]),(model,choices[model]))
                self.assertEqual(meter.records[0]["reasoningEffort"],choices[model])
        for selected in ["deepseek-v4.1-flash-1214@medium","kimi-k3.1-pro@","MiniMax/MiniMax-M4@invalid"]:
            with contextlib.redirect_stderr(io.StringIO()),self.assertRaises(SystemExit):
                cli.parse(["plan","--model","opencode:bailian/"+selected])
        with contextlib.redirect_stderr(io.StringIO()),self.assertRaises(SystemExit):
            cli.parse(args+["--model","opencode:bailian/kimi-k3.1-pro"])

    def test_nine_workers_preserve_tasks_and_budget(self):
        args = ["plan", "--suite", "all", "--model", LABEL, "--board",
                "--budget-cny", "3", "--max-requests", "8"]
        serial = cli.make_plan(cli.parse(args))
        parallel = cli.make_plan(cli.parse(args + ["--jobs", "9"]))
        self.assertEqual(serial["jobs"], 1)
        self.assertEqual(parallel["jobs"], 7)
        self.assertEqual(dict(serial, jobs=7), parallel)
        self.assertEqual((parallel["openCodeMaxRequests"], parallel["openCodeBudgetCny"]), (56, 21))
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            cli.parse(args + ["--jobs", "10"])

    def test_cli_only_is_not_identity(self):
        meter=m.Meter(m.profile(LABEL,12,2))
        event=meter.event(dict(type="step_finish",sessionID=SECRET,model="candidate",
            part=dict(reason="stop",tokens=dict(input=78,output=9,reasoning=5,cache={"read":22}))))
        self.assertEqual(event["usage"],m.wire_usage(USAGE))
        self.assertEqual(meter.summary()["observedModels"],[])
        self.assertEqual(meter.summary()["identity"],"unreported")
        self.assertNotIn(SECRET,json.dumps(meter.summary()))

    def test_reroute_and_limits(self):
        meter=m.Meter(m.profile(LABEL,1,2))
        with patch.object(m,"api",return_value=fixture("model-served")):
            with self.assertRaisesRegex(RuntimeError,"model-mismatch"):
                meter.forward(REQ,io.BytesIO())
        self.assertEqual(meter.summary()["identity"],"mismatch")
        with patch.object(m,"api",side_effect=AssertionError):
            with self.assertRaisesRegex(RuntimeError,"request-limit"):
                meter.forward(REQ,io.BytesIO())
            with self.assertRaisesRegex(RuntimeError,"budget-limit"):
                m.Meter(m.profile(LABEL,12,0.01)).forward(REQ,io.BytesIO())
            with self.assertRaisesRegex(RuntimeError,"request-model"):
                m.Meter(m.profile(LABEL,12,2)).forward(dict(REQ,model="alias"),io.BytesIO())
        with patch.object(m,"api",return_value=fixture(usage=None)):
            with self.assertRaisesRegex(RuntimeError,"incomplete-metering"):
                m.Meter(m.profile(LABEL,12,2)).forward(REQ,io.BytesIO())

    def test_full_reasoning_output_and_detect_truncation(self):
        meter=m.Meter(m.profile(LABEL,None,None))
        large=dict(USAGE,completion_tokens=18000,total_tokens=18100,
                   completion_tokens_details={"reasoning_tokens":17000})
        with patch.object(m,"api",return_value=fixture(usage=large)) as api:
            meter.forward(REQ,io.BytesIO())
            self.assertNotIn("max_completion_tokens",json.loads(api.call_args.args[1]))
        self.assertEqual(meter.summary()["usage"]["reasoning_tokens"],17000)
        truncated=fixture().getvalue().replace(b'"stop"',b'"length"')
        with patch.object(m,"api",return_value=io.BytesIO(truncated)):
            with self.assertRaisesRegex(RuntimeError,"output-limit"):
                meter.forward(REQ,io.BytesIO())

    def test_frontier_only_and_wire_effort(self):
        for name,(effort,_) in m.FRONTIER.items():
            model=name.split("/",1)[1]
            if name.startswith("ark-agent/"):
                continue  # Subscription pricing and isolation have a separate test below.
            with patch.object(m,"api",return_value=fixture(model)) as api:
                meter=m.Meter(m.profile("opencode:"+name,12,2,[10,1,30]))
                meter.forward(dict(REQ,model=model),io.BytesIO())
                payload=json.loads(api.call_args.args[1])
                self.assertEqual(payload["reasoning_effort"],effort)
                self.assertEqual(meter.summary()["estimatedCny"],0.001222)
                self.assertNotIn(SECRET,json.dumps(meter.records))
        with contextlib.redirect_stderr(io.StringIO()):
            for args in (["--model","opencode:bailian/qwen3.7-plus"],["--model",LABEL,"--variant","off"],
                         ["--model",LABEL,"--budget-cny","nan"],["--model",LABEL,"--max-requests","0"]):
                with self.assertRaises(SystemExit):
                    cli.parse(["run",*args])

    def test_agent_plan_only_uses_the_opencode_subscription(self):
        model="doubao-seed-2.1-pro"
        label="opencode:ark-agent/"+model
        args=["run","--model",label,"--task","lsm-quant","--board"]
        p=cli.make_plan(cli.parse(args))["opencode"][label]
        self.assertEqual((p["channel"],p["variant"],p["prices"]),("ark-agent","high",[]))
        with patch.dict(os.environ,{"ARK_API_KEY":"should-not-be-used","ARK_AGENT_PLAN_API_KEY":SECRET}):
            with patch.object(m.urllib.request,"build_opener") as opener:
                m.verify_models([p])
                opener.assert_not_called()
                with self.assertRaises(ValueError):
                    m.api("ark-agent")
                opener.return_value.open.return_value=fixture(model)
                meter=m.Meter(p)
                meter.forward(dict(REQ,model=model),io.BytesIO())
                opener.return_value.open.assert_called_once()
                req=opener.return_value.open.call_args.args[0]
                self.assertEqual(req.full_url,"https://ark.cn-beijing.volces.com/api/plan/v3/chat/completions")
                self.assertEqual(req.get_header("Authorization"),"Bearer "+SECRET)
                payload=json.loads(req.data)
                self.assertEqual((payload["reasoning_effort"],payload["thinking"]["type"]),("high","enabled"))
                self.assertIsNone(meter.summary()["estimatedCny"])
                self.assertNotIn(SECRET,json.dumps([meter.records,meter.summary()]))
        with tempfile.TemporaryDirectory() as d,patch.object(m.Path,"home",return_value=Path(d)),patch.dict(
                os.environ,{"ARK_API_KEY":SECRET,"ARK_AGENT_PLAN_API_KEY":""}):
            with self.assertRaisesRegex(RuntimeError,"ARK_AGENT_PLAN_API_KEY"):
                m.verify_models([p])
        for extra in (["--budget-cny","2"],["--prices","1","1","1"]):
            with contextlib.redirect_stderr(io.StringIO()),self.assertRaises(SystemExit):
                cli.parse(args+extra)

    def test_plan_returned_version_is_pinned_to_the_requested_name(self):
        spec=m.profile("opencode:ark-agent/doubao-seed-2.1-pro",1,None)
        req=dict(REQ,model=spec["requested"])
        version="doubao-seed-2-1-pro-260915"
        self.assertEqual(spec["expectedVersion"],version)
        with patch.object(m,"api",return_value=fixture(version)):
            meter=m.Meter(spec)
            meter.forward(req,io.BytesIO())
            self.assertEqual(meter.summary()["observedModels"],[version])
            self.assertEqual(meter.summary()["identity"],"matched")
            with self.assertRaisesRegex(RuntimeError,"request-limit"):
                meter.forward(req,io.BytesIO())
        for name in ("doubao-seed-2-1-lite-260915","doubao-seed-2-1-pro-260628"):
            with patch.object(m,"api",return_value=fixture(name)),self.assertRaisesRegex(RuntimeError,"model-mismatch"):
                m.Meter(spec).forward(req,io.BytesIO())

    def test_existing_board_review_only_covers_specific_test_imports(self):
        from ledger_review import eligible
        reflect = "banned_import:internal/engine/engine_test.go:reflect"
        self.assertEqual(eligible({"violations":[reflect]}),["reflect"])
        for issue in (reflect.replace("_test.go",".go"),reflect.replace("reflect","unsafe"),
                      "banned_directive:internal/engine/test.go"):
            self.assertEqual(eligible({"violations":[reflect,issue]}),[])

    def test_plan_and_prompt(self):
        import zipfile
        with patch.object(m,"api",side_effect=AssertionError):
            plan=cli.make_plan(cli.parse(["plan","--suite","all","--model",LABEL,"--board"]))
        self.assertEqual([plan[k] for k in ("calls","openCodeMaxRequests","openCodeBudgetCny","jobs")],[7,None,None,1])
        for key in ten.ALL:
            task=ten.frozen(key)
            with tempfile.TemporaryDirectory() as d, zipfile.ZipFile(oc.ROOT/task["archive"]) as z:
                z.extractall(d)
                self.assertEqual(oc.sha(oc.prompt(key,Path(d)).encode()),task["promptHash"])

    @unittest.skipUnless(os.getenv("BENCH_TEST_DOCKER")=="1","offline Docker integration")
    def test_real_cli_with_fixture_and_docker_grade(self):
        tools=[("glob",dict(pattern="**/*.go")),("grep",dict(pattern="Engine")),("read",dict(filePath="/work/TASK.md")),
               ("write",dict(filePath="/work/internal/engine/one.go",content="package engine\n")),
               ("bash",dict(command="go test ./...",description="test"))]
        bodies=[]
        def fake(channel,body):
            d=json.loads(body)
            bodies.append(d)
            return fixture(tool=tools.pop(0) if tools else None)
        with tempfile.TemporaryDirectory() as tmp, patch.object(m,"api",side_effect=fake), \
                patch.object(oc,"verify_models"), patch.object(ten,"BOARD",Path(tmp)/"board"):
            dest=Path(tmp)/"local"
            args=["run","--task","lsm-quant","--model",LABEL,"--out",str(dest)]
            args.append("--board")
            self.assertEqual(cli.main(args),1)
            a=read(dest/"job-01/attempt.json")
            self.assertTrue(a["usable"])
            self.assertEqual(a["tools"],dict(read=1,write=1,bash=1,glob=1,grep=1))
            self.assertEqual(a["usage"]["input_tokens"],600)
            self.assertEqual(a["usage"]["output_tokens"],84)
            self.assertEqual(len(bodies),6)
            self.assertTrue(all("max_steps" not in b and "max_tokens" not in b and "max_completion_tokens" not in b for b in bodies))
            self.assertIn("/work/internal/engine/engine.go", bodies[1]["messages"][-1]["content"])
            self.assertIn("matches", bodies[2]["messages"][-1]["content"])
            self.assertTrue(all(b["reasoning_effort"]=="xhigh" for b in bodies))
            self.assertTrue(any(msg.get("reasoning_content")==SECRET for msg in bodies[-1]["messages"]))
            self.assertTrue(all(t["function"]["name"] in ("edit","write","read","glob","grep","bash")
                                for t in bodies[0]["tools"]))
            for f in Path(tmp).rglob("*"):
                if f.is_file():
                    self.assertNotIn(SECRET.encode(),f.read_bytes())
            self.assertEqual(read(dest/"scores.json")["entries"][0]["status"],"FAIL")
            for record in map(read,ten.BOARD.glob("*.json")):
                self.assertEqual(record["entries"][0]["status"],"FAIL")
                self.assertNotIn("estimatedCny",record["entries"][0])


if __name__=="__main__":
    unittest.main()
