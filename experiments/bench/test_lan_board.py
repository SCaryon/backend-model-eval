"""Exercise the LAN view without listening on a socket or calling a model."""
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

sys.path.insert(0,str(Path(__file__).resolve().parent))
import lan_board


class LanBoardTests(unittest.TestCase):
    def setUp(self):
        self.workspace = tempfile.TemporaryDirectory()
        self.addCleanup(self.workspace.cleanup)
        self.source = Path(self.workspace.name)/'scores.json'
        self.data = {
            'now': 123, 'finished': False, 'report': True, 'tasks': {'B': '遗留对账'},
            'entries': [{'id': 'job-90', 'key': 'B', 'provider': 'agy', 'model': 'Gemini Carbon',
                         'label':'agy:model','status':'DEV', 'attempted': True,
                         'failed':['private-test-name'], 'explanation':'private-diagnostics',
                         'error':'private-error','archive':True,'benchmark':{'raw':'private-log'}}],
            'standings': [{'label':'agy:model','ac':0,'rank':None,'penaltyMs':0,'secret':'private-credential'}],
        }
        self.source.write_text(json.dumps(self.data))
        self.server = SimpleNamespace(server_address=('192.168.31.123',8765),source=self.source)

    def get(self, path, host='192.168.31.123:8765', method='GET'):
        sock=Mock()
        sock.makefile.return_value=io.BytesIO(f"{method} {path} HTTP/1.1\r\nHost: {host}\r\n\r\n".encode())
        body=io.BytesIO()
        sock.sendall.side_effect=body.write
        lan_board.Request(sock,('192.168.31.100',1234),self.server)
        headers, content = body.getvalue().split(b'\r\n\r\n',1)
        return int(headers.split()[1]), headers, content

    def test_lan_only(self):
        for address in ('0.0.0.0/0','192.168.1.1/8','198.51.100.9/24','127.0.0.1/8'):
            with self.assertRaises(ValueError):
                lan_board.private_address(address)
        self.server.subnet=lan_board.private_address('192.168.31.123/24').network
        for ip,allowed in [('192.168.31.2',True), ('192.168.32.2',False), ('198.51.100.9',False)]:
            self.assertEqual(lan_board.Board.verify_request(self.server,Mock(),(ip,1234)),allowed)
        self.assertEqual(self.get('/',host='wrong.invalid')[0],403)

    def test_serve_only_the_view_and_public_scores(self):
        for path in ['/', '/index.html']:
            code, headers, content=self.get(path)
            self.assertEqual(code,200)
            self.assertIn(b'Content-Security-Policy',headers)
            self.assertIn(b'/scores.json',content)
        for path in ['/live.js','/job-01/changes.zip','/job-90/attempt.json','/plan.json','/starters/B.zip','/README.md']:
            self.assertEqual(self.get(path)[0],404)
        self.assertEqual(self.get('/scores.json',method='POST')[0],501)
        self.assertEqual(self.get('/scores.json',method='HEAD')[2],b'')
        code, headers, body=self.get('/scores.json?v=1')
        self.assertEqual(code,200)
        self.assertIn(b'Cache-Control: no-store',headers)
        self.assertNotIn(b'private-',body)
        self.assertIsNone(json.loads(body)['standings'][0]['rank'])

    def test_timeout_requires_matching_receipt_and_full_duration(self):
        common = dict(key="B", provider="opencode", channel="ark-agent", variant="max")
        row = dict(common, status="INVALID", attempted=True, model="example", ms=2700429)
        receipt = dict(common, requested="example", timeout=True, usable=False, identity="matched",
                       elapsedMs=row["ms"], failures=["BrokenPipeError","incomplete-session"])
        for change in [dict(timeout=False), dict(identity="mismatch"), dict(requested="other"),
                       dict(failures=["provider-error"]), dict(elapsedMs=1000),dict(usable=True)]:
            lan_board.apply_timeout(row, {**receipt, **change})
            self.assertEqual(row["status"], "INVALID")
        early = dict(row, ms=1000)
        lan_board.apply_timeout(early, dict(receipt, elapsedMs=1000))
        self.assertEqual(early["status"], "INVALID")
        lan_board.apply_timeout(row, receipt)
        self.assertEqual((row["status"],row["verdict"],row["score"]), ("FAIL","TLE",0))

    def test_interruption_categories_do_not_publish_diagnostics(self):
        for raw, expected in [('check-command','command'),('outside-project','path'),
                              ('timeout','timeout'),('待复核','pending'),('unexpected','unknown')]:
            self.data['entries'][0].update(status='INVALID',error=raw+' /private/path')
            self.source.write_text(json.dumps(self.data))
            body = self.get('/scores.json')[2]
            self.assertEqual(json.loads(body)['entries'][0]['reason'],expected)
            self.assertNotIn(b'private',body)

    def test_partial_opencode_uses_same_ranking_and_skips_unscheduled(self):
        self.data["tasks"]={str(i):str(i) for i in range(10)}
        def group(name,ms):
            return [dict(id=name+str(i),key=str(i),model=name,label=name,provider="opencode",
                         status="AC" if i==0 else "FAIL",ms=ms,error="private-error") for i in range(10)]
        self.data["entries"]=group("base",100)
        self.data["standings"]=[dict(label="base",rank=1,ac=1)]
        self.source.write_text(json.dumps(self.data))
        folder=self.source.parent/"more"
        folder.mkdir()
        for name,ms in (("a",99),("b",99),("trial",1)):
            items=group(name,ms)
            if name=="trial":
                items=items[:1]
            (folder/(name+".json")).write_text(json.dumps(dict(entries=items,ranked=name!="trial",now=150,finished=True)))
        scores=lan_board.public_scores(self.source,folder)
        self.assertEqual([(r["label"],r["rank"],r["penaltyMs"]) for r in scores["standings"]],
                         [("trial",1,1),("a",2,99),("b",2,99),("base",4,100)])
        self.assertEqual(len(scores["entries"]),40)
        self.assertEqual(scores["standings"][0]["counted"],1)
        self.assertEqual(sum(r["status"]=="NOT_RUN" for r in scores["entries"]),9)
        self.assertNotIn("trials",scores)
        self.assertNotIn("private-",json.dumps(scores))
        self.assertEqual(json.loads(self.source.read_text()),self.data)

    def test_retries_do_not_duplicate_or_replace_a_judged_attempt(self):
        folder=self.source.parent/"runs"
        folder.mkdir()
        (self.source.parent/"plan.json").write_text(json.dumps({"effort":"medium"}))
        for i,(status,ms) in enumerate([("INVALID",160000),("DEV",None),("AC",1000),("AC",500)]):
            item=dict(id="item-"+str(i),label="opencode:bailian/qwen4-max@xhigh",model="qwen4-max",
                      variant="xhigh",key="B",provider="opencode",status=status,started=i+1,
                      ms=ms,estimatedCny=5.23,inputTokens=12)
            (folder/(str(i)+".json")).write_text(json.dumps(dict(entries=[item],now=125+i,finished=status!="DEV")))
            scores=lan_board.public_scores(self.source,folder)
            self.assertEqual(len(scores["entries"]),2)
            old,new=scores["entries"]
            self.assertEqual([old["effort"],new["effort"]],["medium","xhigh"])
            self.assertNotIn("estimatedCny",new)
            self.assertNotIn("inputTokens",new)
            self.assertEqual(new["status"],status)
            if i<2:
                self.assertFalse(any(r["rank"] for r in scores["standings"]))
        self.assertEqual(scores["standings"][0]["penaltyMs"],1000)
        self.assertEqual(new["id"],"item-2")
        self.assertEqual([r["id"] for r in scores["extraSubmissions"]],["item-3"])
        self.assertNotIn("estimatedCny",json.dumps(scores))

    def test_only_reviewed_failure_names_leave_board(self):
        row=self.data["entries"][0]
        row.update(status="FAIL",failed=["build","private-test-name",{"raw":"private-log"}])
        self.source.write_text(json.dumps(self.data))
        body=self.get('/scores.json')[2]
        self.assertNotIn(b"private-",body)
        self.assertEqual([c["name"] for c in json.loads(body)["entries"][0]["failedChecks"]],["build"])

    def test_ledger_gates_are_not_individual_failures(self):
        gates=["L1.bronze_basicAnomalies","L2.silver_crossOrderNettingAndProration",
               "L3.gold_inFlightSlaBoundaryAndReversalTiming","L4.challenger_80kPeakBatchThroughputAndMemory"]
        row=dict(key="ledger-audit",failed=gates,benchmark=dict(tier1Passed=18,tier1Total=20,
                 tier2Passed=17,tier2Total=18,tier3Passed=19,tier3Total=19,
                 firstFailure="Tier1:T1_17_empty_primary_keys mismatch: private-input"))
        info=lan_board.failure_details(row)
        self.assertEqual([c["name"] for c in info["failedChecks"]],gates[:2])
        self.assertIn("T1_17_empty_primary_keys",str(info))
        self.assertNotIn("private",str(info))
        row.update(failed=["L0.selfAndRaceTests"]+gates,benchmark=None)
        self.assertEqual([c["name"] for c in lan_board.failure_details(row)["failedChecks"]],["L0.selfAndRaceTests"])

    def test_failure_reason_never_returns_raw_log(self):
        row=self.data["entries"][0]
        row.update(status="FAIL",key="move",failed=["messages.517"])
        job=self.source.parent/row["id"]
        job.mkdir()
        (job/"grade.json").write_text(json.dumps(dict(checks={"messages.517":False},
            diagnostics={"failure":"ops.move: expected conflict, received ok private-log"})))
        self.source.write_text(json.dumps(self.data))
        body=self.get("/scores.json")[2]
        self.assertNotIn(b"private-",body)
        self.assertIn("本应拒绝",json.loads(body)["entries"][0]["failureReason"])

    def test_live_updates_and_read_failure(self):
        self.data['finished']=True
        self.data['entries'][0]['status']='AC'
        self.source.write_text(json.dumps(self.data))
        result=json.loads(self.get('/scores.json')[2])
        self.assertTrue(result['finished'])
        self.assertEqual(result['entries'][0]['status'],'AC')
        self.source.write_text('invalid')
        self.assertEqual(self.get('/scores.json')[0],503)


if __name__=='__main__':
    unittest.main()
