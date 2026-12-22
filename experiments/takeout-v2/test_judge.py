"""Regression tests for transport and incomplete grading, with no Docker dependency."""
import io
import json
import http.client
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch, Mock
if __package__:
    from . import driver, run
else:
    import driver, run


class JudgeTests(unittest.TestCase):
    def reset_judge(self):
        for data in (driver.ledger, driver.events, driver.attempts, driver.pending, driver.checks, driver.metrics):
            data.clear()

    def tearDown(self):
        self.reset_judge()

    def test_leading_whitespace_is_valid_json(self):
        with patch.object(driver.http.client, 'HTTPConnection') as connection:
            response = connection.return_value.getresponse.return_value
            response.status = 200
            response.read.return_value = b' \n\t{"ID":"u.shared"}\r\n'
            self.assertEqual(driver.create('shared', ['one']), (200, {'id': 'u.shared'}))

    def test_individual_receipts_and_merchant(self):
        oid = 'u.shared'
        driver.ledger.update(d=(oid, 'debit', 100, 0), a=(oid, 'refund', 60, 1), b=(oid, 'refund', 40, 2))
        driver.events.update(p=(oid, 'paid', 100, 0, 'M03'), a=(oid, 'refunded', 40, 2, 'M03'),
                             b=(oid, 'refunded', 60, 1, 'M03'))
        def valid():
            return driver.settled(oid, 'M03', [60, 40])
        self.assertTrue(valid())  # notification order may differ
        with patch.dict(driver.ledger, a=(oid, 'refund', 50, 1), b=(oid, 'refund', 50, 2)):
            self.assertFalse(valid())
        with patch.dict(driver.events):
            del driver.events['a']
            self.assertFalse(valid())
        with patch.dict(driver.events, b=(oid, 'refunded', 60, 1, 'M99')):
            self.assertFalse(valid())
        driver.events['r'] = (oid, 'rejected', 0, 3, 'M03')
        self.assertTrue(driver.settled(oid, 'M03', [60, 40], True))
        driver.events['r2'] = driver.events['r']
        self.assertFalse(driver.settled(oid, 'M03', [60, 40], True))

    def test_close_and_compensation_have_per_order_deadlines(self):
        for close_after, refund_after, expected in [(4.1, 5.9, []), (8.5, .1, ['L1.timeout']), (4.1, 7.2, ['L0.late'])]:
            with self.subTest(close=close_after, refund=refund_after):
                self.reset_judge()
                now = 0
                closed = {}
                due = {}
                def advance(seconds):
                    nonlocal now
                    now += seconds
                    for oid, when in due.items():
                        if now >= when:
                            driver.ledger['refund:' + oid] = (oid, 'refund', 100, when)

                def call(node, path, body=None, key='', **kwargs):
                    if path.startswith('/admin/'):
                        return 200, {}
                    if path == '/orders':
                        closed['u.' + key] = now + close_after
                        return 200, {'id': 'u.' + key}
                    if path == '/skus/late':
                        return 200, {'stock': 2 - sum(t > now for t in closed.values())}
                    if path == '/payment-events':
                        oid = body['order_id']
                        due.setdefault(oid, now + (refund_after if oid == 'u.cancel' else .1))
                        return 200, {}
                    oid = path.split('/')[2]
                    if path.endswith('/pay'):
                        driver.attempts.append((oid, 'debit', 'debit:' + oid))
                        if oid == 'u.timeout':
                            advance(1.8)
                        return 202, {}
                    if path.endswith('/cancel'):
                        closed[oid] = now
                        return 200, {}
                    return 200, {'state': 'closed' if now >= closed[oid] else 'open'}

                with patch.object(driver, 'call', call), patch.object(driver, 'clock', lambda: now), \
                     patch.object(driver, 'time', Mock(sleep=advance)):
                    driver.late()
                self.assertEqual([k for k, v in driver.checks.items() if not v], expected)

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
