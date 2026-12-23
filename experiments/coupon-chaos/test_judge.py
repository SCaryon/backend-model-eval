"""Offline unit tests for coupon-chaos judge, remainder allocation oracle, and ledger auditor (no Docker needed)."""
import hashlib, http.client, io, itertools, json, tempfile, threading, unittest, zipfile
from pathlib import Path
from unittest.mock import Mock, patch

HERE = Path(__file__).resolve().parent
if __package__:
    from . import driver, run
else:
    import driver, run


class CouponChaosJudgeTests(unittest.TestCase):
    def tearDown(self):
        driver.ledger.clear()
        driver.events.clear()
        driver.attempts.clear()
        driver.pending_debits.clear()
        driver.drop_once.clear()
        driver.dropped_debits.clear()
        driver.metrics.clear()
        driver.checks.clear()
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
        self.assertEqual(driver.allocate_shares([100, 100, 1], 100), [51, 50, 0])
        self.assertEqual(driver.allocate_shares([100, 100, 1], 200), [1, 0, 0])
        self.assertEqual(driver.allocate_shares([1, 1, 1], 3), [0, 0, 0])
        for prices in itertools.product(range(1, 5), repeat=4):
            for discount in range(sum(prices) + 1):
                shares = driver.allocate_shares(prices, discount)
                self.assertEqual(sum(shares), sum(prices) - discount)
                self.assertTrue(all(0 <= a <= b for a, b in zip(shares, prices)))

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
             patch.object(driver, "get_coupon", return_value=(200, dict(coupon_id="u1.C100", code="C100", state="used"))), \
             patch.object(driver, "get_stock", return_value=7):
            ok, reason = driver.audit_order_invariants(["u1.o1"], sku_init, sku_prices, coupons)
            self.assertFalse(ok)
            self.assertIn("ledger net", reason)

            # Fix refund and deliver the merchant event.
            driver.ledger["r1"] = ("u1.o1", "refund", 200, 2.0)
            driver.events["r1"] = ("u1.o1", "refunded", 200, 2.1)
            self.assertFalse(driver.audit_order_invariants(["u1.o1"], sku_init, sku_prices, coupons)[0])
            orders["u1.o1"]["refunded"] = 200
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

    def test_absence_requires_an_explicit_decline_and_no_effects(self):
        op = ("create", "u.a", ("u", "a", [("s", 1)], "M03", ""), False)
        with patch.object(driver, "get_order", return_value=(404, {})), patch.object(driver, "get_stock", return_value=2):
            for status in (0, 200, 404, 409, 500):
                with self.subTest(status=status):
                    evidence = driver.Receipts()
                    evidence.observe(op, (status, {}))
                    result = driver.audit_seed(["u.a"], ["s"], {"s": 2}, {"s": 100}, {}, evidence)
                    self.assertEqual(result[0], status == 409, result)
            self.assertFalse(driver.audit_order_invariants(["u.a"], {}, {}, {})[0])
            evidence = driver.Receipts()
            evidence.observe(op, (409, {}))
            evidence.observe(op, (200, {}))
            self.assertFalse(driver.audit_order_invariants(["u.a"], {}, {}, {}, evidence)[0])
            evidence = driver.Receipts()
            evidence.observe(op, (409, {}))
            driver.events["e"] = ("u.a", "paid", 100, 0, "M03")
            self.assertFalse(driver.audit_order_invariants(["u.a"], {}, {}, {}, evidence)[0])

    def test_failed_seed_cannot_disappear_from_global_audit(self):
        # Let claims succeed normally. Only order requests return 500.
        def claim(code, user, node):
            if int(user[-1]) < 3:
                return 200, {"coupon_id": user + "." + code}
            return 409, {"code": "COUPON_UNAVAILABLE"}

        ids = []
        with patch.multiple(driver, init_sku=Mock(), init_coupon=Mock(), claim_coupon=claim,
                            clock=itertools.count(step=10).__next__, create_order=Mock(return_value=(500, {})),
                            order_act=Mock(return_value=(500, {})), get_order=Mock(return_value=(404, {})),
                            get_stock=Mock(return_value=18)):
            driver.fuzz_orders(ids, {}, {}, {}, driver.Receipts())
        self.assertEqual(len(set(ids)), 120)
        seeds = driver.metrics["chaosSeeds"]
        self.assertEqual(len(seeds), 5)
        self.assertEqual(sum(row["statuses"][500] for row in seeds), 713)
        self.assertTrue(all(not row["passed"] and "HTTP 500" in row["reason"] for row in seeds))
        self.assertFalse(driver.checks["L2.chaosFuzzer"])
        self.assertFalse(driver.checks["L0.globalLedger"])

    def test_failed_action_is_recorded_even_when_creates_succeed(self):
        for action in ("return", "confirm", "reject", "cancel", "pay"):
            evidence = driver.Receipts()
            evidence.observe(("create", "u.a", ("u", "a", [("s", 1)], "M03", ""), False), (200, {}))
            evidence.observe((action, "u.a", (), False), (503, {}))
            self.assertTrue(evidence.errors)

    def test_conflicting_create_can_win_but_two_payloads_cannot(self):
        evidence = driver.Receipts()
        first = ("conflict_create", "u.a", ("u", "a", [("s", 2)], "M03", ""), False)
        other = ("create", "u.a", ("u", "a", [("s", 1)], "M03", ""), False)
        evidence.observe(other, (409, {}))
        evidence.observe(first, (200, {"id": "u.a"}))
        actual = dict(id="u.a", state="closed", paid=False, amount=200, refunded=0,
                      items=[dict(sku="s", qty=2, returned=0)])
        with patch.object(driver, "get_order", return_value=(200, actual)), patch.object(driver, "get_stock", return_value=2):
            def audit():
                return driver.audit_order_invariants(["u.a"], {"s": 2}, {"s": 100}, {}, evidence)[0]
            self.assertTrue(audit())
            with patch.dict(actual, amount=100, items=[dict(sku="s", qty=1, returned=0)]):
                self.assertFalse(audit())
            evidence.observe(other, (200, {"id": "u.a"}))
            self.assertFalse(audit())

    def test_order_fields_quota_and_actual_coupon_state(self):
        orders = {}
        for user in ("u", "v"):
            oid = user + ".a"
            orders[oid] = dict(id=oid, state="paid", amount=80, paid=True, refunded=0,
                               coupon_id=user + ".C", items=[dict(sku="s", qty=1, returned=0)])
            driver.ledger[oid] = (oid, "debit", 80, 0)
            driver.events[oid] = (oid, "paid", 80, 0, "M03")
        with patch.object(driver, "get_order", side_effect=lambda oid, *_: (200, orders[oid])), \
             patch.object(driver, "get_coupon", return_value=(200, dict(coupon_id="u.C", code="C", state="locked"))) as query, \
             patch.object(driver, "get_stock", return_value=1):
            def audit(ids=("u.a",), evidence=None):
                return driver.audit_order_invariants(ids, {"s": 2}, {"s": 100}, {"C": (100, 20, 1)}, evidence)
            self.assertTrue(audit()[0])
            query.return_value[1]["state"] = "used"
            self.assertTrue(audit()[0])
            query.return_value[1]["state"] = "available"
            self.assertFalse(audit()[0])
            query.return_value[1]["state"] = "locked"
            for key, value in (("amount", 1), ("paid", False), ("refunded", 123), ("state", "lost"), ("id", "v.a")):
                with self.subTest(key=key), patch.dict(orders["u.a"], {key: value}):
                    self.assertFalse(audit()[0])
            self.assertIn("quota", audit(list(orders))[1])
            evidence = driver.Receipts()
            evidence.claim("C", "u", (200, {"coupon_id": "u.C"}))
            evidence.observe(("create", "u.a", ("u", "a", [("s", 1)], "M03", "u.C"), False), (200, {}))
            evidence.observe(("pay", "u.a", (), False), (202, {}))
            for _ in range(2):
                evidence.observe(("return", "u.a", ("u", "r", [("s", 1)]), False), (202, {}))
            self.assertFalse(audit(evidence=evidence)[0])
            orders["u.a"].update(items=[dict(sku="s", qty=1, returned=1)], refunded=80)
            driver.ledger["ret"] = ("u.a", "refund", 80, 1)
            driver.events["ret"] = ("u.a", "refunded", 80, 2, "M03")
            self.assertFalse(audit(evidence=evidence)[0])
            query.return_value[1]["state"] = "available"
            self.assertFalse(audit(evidence=evidence)[0])
            query.return_value[1]["state"] = "used"
            self.assertTrue(audit(evidence=evidence)[0])
            driver.events["ret"] = ("u.a", "refunded", 80, 2, "M99")
            self.assertFalse(audit(evidence=evidence)[0])

    def test_rejection_distinguishes_manual_returns_from_automatic_refund(self):
        # Both versions mark all items settled after rejection. Only the
        # successful return request consumes the coupon permanently.
        order = dict(id="u.a", state="rejected", amount=180, paid=True, refunded=180, coupon_id="u.C",
                     items=[dict(sku="s", qty=2, returned=2)])
        coupon = dict(coupon_id="u.C", code="C", state="available")
        receipts = driver.Receipts()
        receipts.created["u.a"] = ([("s", 2)], "M03", "u.C")
        receipts.actions["u.a"] = {"pay", "reject"}
        driver.ledger.update(d=("u.a", "debit", 180, 1), auto=("u.a", "refund", 180, 3))
        driver.events.update(p=("u.a", "paid", 180, 1, "M03"), r=("u.a", "rejected", 0, 3, "M03"))
        with patch.object(driver, "get_order", return_value=(200, order)), \
             patch.object(driver, "get_coupon", return_value=(200, coupon)), \
             patch.object(driver, "get_stock", return_value=0):
            def valid():
                return driver.audit_order_invariants(["u.a"], {"s": 2}, {"s": 100}, {"C": (100, 20, 1)}, receipts)[0]
            self.assertTrue(valid())
            coupon["state"] = "used"
            self.assertFalse(valid())
            receipts.observe(("return", "u.a", ("u", "r", [("s", 1)]), False), (200, {}))
            driver.ledger.update(manual=("u.a", "refund", 90, 2), auto=("u.a", "refund", 90, 3))
            self.assertFalse(valid())
            driver.events["ret"] = ("u.a", "refunded", 90, 2, "M03")
            self.assertTrue(valid())
            coupon["state"] = "available"
            self.assertFalse(valid())

    def test_closed_order_cannot_net_out_duplicate_debits(self):
        order = dict(id="u.a", state="closed", amount=100, paid=True, refunded=100,
                     items=[dict(sku="s", qty=1, returned=0)])
        with patch.object(driver, "get_order", return_value=(200, order)), patch.object(driver, "get_stock", return_value=1):
            for count in (1, 2):
                driver.ledger["d" + str(count)] = ("u.a", "debit", 100, 1)
                driver.ledger["r" + str(count)] = ("u.a", "refund", 100, 2)
                order["refunded"] = count * 100
                ok, reason = driver.audit_order_invariants(["u.a"], {"s": 1}, {"s": 100}, {})
                self.assertEqual(ok, count == 1, reason)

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
        manifest = json.loads((HERE / "manifest.json").read_text())
        for name, expected in manifest["files"].items():
            self.assertEqual(hashlib.sha256((HERE / name).read_bytes()).hexdigest(), expected, name)
        self.assertEqual(hashlib.sha256(starter.read_bytes()).hexdigest(), manifest["starterSha256"])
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
