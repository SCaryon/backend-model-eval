"""Regression tests for transport and incomplete grading, with no Docker dependency."""
import io
import json
import http.client
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch, Mock
sys.path.insert(0, str(Path(__file__).resolve().parent))
import driver
import run


class JudgeTests(unittest.TestCase):
    def test_chunked_debit(self):
        with driver.Sink(('127.0.0.1', 0), driver.Receiver) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            client = http.client.HTTPConnection(*server.server_address, timeout=3)
            try:
                body = json.dumps(dict(order_id='u.test', kind='debit', event_key='evt', cents=40)).encode()
                client.request('POST', '/wallet/debits', iter([body[:9], body[9:]]), encode_chunked=True)
                self.assertEqual(client.getresponse().status, 200)
                self.assertEqual(driver.amount('u.test','debit'), 40)
            finally:
                client.close()
                server.shutdown()
                driver.ledger.clear()
                driver.attempts.clear()

    def test_empty_actions(self):
        with patch.object(driver,'call') as send:
            for action in ('confirm','reject','pay','cancel'):
                driver.act('order',action)
                self.assertEqual(send.call_args.args[2], {})
            driver.act('order','refunds',cents=65)
            self.assertEqual(send.call_args.args[2], {'cents':65})

    def test_partial_report(self):
        with tempfile.TemporaryDirectory() as d:
            binary = Path(d)/'server'
            binary.write_bytes(b'fixture')
            for partial in (True, False):
                output = 'RESULT {"checks":{"L1.boot":true},"metrics":{}}\n' if partial else ''
                output += 'Traceback (most recent call last):\nAssertionError\n'
                proc = Mock(returncode=1, stdout=io.StringIO(output))
                with patch.object(run,'docker',return_value='accepting connections'), \
                     patch.object(run.sp,'Popen',return_value=proc), \
                     patch.object(run.sp,'run',return_value=Mock(stdout='',stderr='')), \
                     patch.object(run.tempfile,'mkdtemp',return_value=d):
                    result = run.trial('candidate','basic',str(binary))
                self.assertFalse(result['checks']['phaseComplete'])
                self.assertTrue(result['checks']['L0.logs'])
                self.assertEqual('L1.boot' in result['checks'],partial)
                self.assertTrue(result['interrupted']['requiresReview'])
                self.assertEqual(result,json.loads((Path(d)/'candidate-basic.json').read_text()))


if __name__=='__main__':
    unittest.main()
