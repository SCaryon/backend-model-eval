"""Offline unit tests for coupon-chaos judge, remainder allocation oracle, and ledger auditor (no Docker needed)."""
import http.client, io, json, sys, tempfile, threading, unittest, zipfile
from pathlib import Path
from unittest.mock import Mock, patch

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import driver
import run


class CouponChaosJudgeTests(unittest.TestCase):
    def tearDown(self):
        driver.ledger.clear()
        driver.events.clear()
        driver.attempts.clear()
        driver.pending_debits.clear()
        driver.drop_once.clear()
        driver.dropped_debits.clear()
        driver.slow_wallet = False
        driver.slow_merchant = False
        driver.trap = None

    def test_allocate_shares_remainder_conservation(self):
        # 3 * 100 with 100 discount -> discounts [33, 33, 34] -> payable shares [67, 67, 66], sum == 200
        self.assertEqual(driver.allocate_shares([100, 100, 100], 100), [67, 67, 66])
        # Asymmetric multi-SKU prices: [90, 125, 160] = 375, discount 77 -> d0=18, d1=25, d2=34 -> shares [72, 100, 126], sum == 298
        shares = driver.allocate_shares([90, 125, 160], 77)
        self.assertEqual(shares, [72, 100, 126])
        self.assertEqual(sum(shares), 375 - 77)
        # No coupon
        self.assertEqual(driver.allocate_shares([110, 220], 0), [110, 220])

    def test_seed_audit_does_not_charge_inventory_from_earlier_batches(self):
        initial = {"earlier": 4, "fresh": 18}
        with patch.object(driver, "get_stock", side_effect=lambda s, node: 2 if s == "earlier" else 18) as stock:
            ok, reason = driver.audit_seed([], ["fresh"], initial, {}, {})
            self.assertTrue(ok, reason)
            self.assertEqual({call.args[0] for call in stock.call_args_list}, {"fresh"})
            self.assertEqual(initial["earlier"], 4)
        with patch.object(driver, "get_stock", return_value=16), patch.object(driver, "wait", side_effect=lambda fn, timeout: fn()):
            self.assertFalse(driver.audit_seed([], ["fresh"], initial, {}, {})[0])

    def test_oracle_catches_rounding_drift_and_double_coupon(self):
        sku_init = {"apple": 10}
        sku_prices = {"apple": 100}
        coupons = {"C100": (300, 100, 1)}

        orders = {
            "u1.o1": {
                "id": "u1.o1",
                "state": "confirmed",
                "amount": 200,
                "paid": True,
                "refunded": 198,
                "coupon_id": "u1.C100",
                "items": [{"sku": "apple", "qty": 3, "returned": 3}],
            }
        }
        driver.ledger["d1"] = ("u1.o1", "debit", 200, 1.0)
        driver.ledger["r1"] = ("u1.o1", "refund", 198, 2.0)  # 2 cents under-refunded due to floor bug!
        driver.events["e1"] = ("u1.o1", "paid", 200, 1.1)

        with patch.object(driver, "get_order", side_effect=lambda oid, u, n="a": (200, orders[oid])), \
             patch.object(driver, "get_stock", return_value=7):
            ok, reason = driver.audit_order_invariants(["u1.o1"], sku_init, sku_prices, coupons)
            self.assertFalse(ok)
            self.assertIn("ledger net", reason)

            # Fix refund and deliver the merchant event.
            driver.ledger["r1"] = ("u1.o1", "refund", 200, 2.0)
            driver.events["r1"] = ("u1.o1", "refunded", 200, 2.1)
            ok, reason = driver.audit_order_invariants(["u1.o1"], sku_init, sku_prices, coupons)
            self.assertTrue(ok, reason)

            # Add second active order reusing the same used coupon -> caught!
            orders["u1.o2"] = {
                "id": "u1.o2",
                "state": "paid",
                "amount": 200,
                "paid": True,
                "refunded": 0,
                "coupon_id": "u1.C100",
                "items": [{"sku": "apple", "qty": 3, "returned": 0}],
            }
            driver.ledger["d2"] = ("u1.o2", "debit", 200, 3.0)
            driver.events["e2"] = ("u1.o2", "paid", 200, 3.1)
            ok, reason = driver.audit_order_invariants(["u1.o1", "u1.o2"], sku_init, sku_prices, coupons)
            self.assertFalse(ok)
            self.assertIn("double-used", reason)

    def test_receiver_chunked_and_drop_once(self):
        with driver.Sink(("127.0.0.1", 0), driver.Receiver) as srv:
            threading.Thread(target=srv.serve_forever, daemon=True).start()
            driver.drop_once.add(("u.d", "debit"))
            c1 = http.client.HTTPConnection(*srv.server_address, timeout=2)
            body = json.dumps(dict(order_id="u.d", kind="debit", event_key="ek1", cents=150)).encode()
            try:
                c1.request("POST", "/wallet/debits", body)
                with self.assertRaises(http.client.HTTPException):
                    c1.getresponse()
            finally:
                c1.close()
            # Side-effect was recorded before connection drop; retry with same event_key deduplicates cleanly
            self.assertEqual(driver.amount("u.d", "debit"), 150)
            c2 = http.client.HTTPConnection(*srv.server_address, timeout=2)
            try:
                c2.request("POST", "/wallet/debits", iter([body[:10], body[10:]]), encode_chunked=True)
                self.assertEqual(c2.getresponse().status, 200)
                self.assertEqual(driver.amount("u.d", "debit"), 150)
            finally:
                c2.close()
                srv.shutdown()

    def test_partial_report_resilience_and_starter_archive(self):
        starter = HERE / "starter.zip"
        self.assertTrue(starter.is_file(), "starter.zip must exist")
        with zipfile.ZipFile(starter) as zf:
            self.assertIsNone(zf.testzip())
            for doc in ("TASK.md", "PRD.md", "BOUNDS.md"):
                self.assertEqual(zf.read(doc), (HERE / doc).read_bytes())

        with tempfile.TemporaryDirectory() as d:
            binary = Path(d) / "server"
            binary.write_bytes(b"fixture")
            output = 'noise RESULT not-json\nRESULT {"checks":{"L1.boot":true},"metrics":{}}\nTraceback:\nAssertionError\n'
            proc = Mock(returncode=1, stdout=io.StringIO(output))
            with patch.object(run, "docker", return_value="accepting connections"), \
                 patch.object(run.sp, "Popen", return_value=proc), \
                 patch.object(run.sp, "run", return_value=Mock(stdout="", stderr="")), \
                 patch.object(run.tempfile, "mkdtemp", return_value=d):
                res = run.trial("candidate", "chaos", str(binary))
            self.assertFalse(res["checks"]["phaseComplete"])
            self.assertTrue(res["checks"]["L1.boot"])
            self.assertTrue(res["interrupted"]["requiresReview"])


if __name__ == "__main__":
    unittest.main()
