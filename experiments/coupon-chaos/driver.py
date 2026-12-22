"""Isolated black-box judge and deterministic stateful chaos fuzzer for coupon-chaos."""
import http.client, http.server, json, os, random, socket, sys, threading, time
from concurrent.futures import ThreadPoolExecutor

clock = time.monotonic
lock = threading.Lock()
ledger = {}
events = {}
attempts = []
pending_debits = set()
slow_merchant = False
slow_wallet = False
drop_once = set()
dropped_debits = set()
trap = None
trapped = threading.Event()
release_trap = threading.Event()


def allocate_shares(unit_prices, discount):
    """Exact per-unit payable cents per PRD: expand sorted by SKU, floor share on first N-1, remainder on last."""
    n = len(unit_prices)
    if n == 0:
        return []
    total = sum(unit_prices)
    if discount <= 0:
        return list(unit_prices)
    shares = []
    used_disc = 0
    for i, p in enumerate(unit_prices):
        if i < n - 1:
            d = (discount * p) // total
            used_disc += d
        else:
            d = discount - used_disc
        shares.append(p - d)
    return shares


class Receiver(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        if self.headers.get("Transfer-Encoding", "").lower() == "chunked":
            data = bytearray()
            while True:
                n = int(self.rfile.readline(4096).split(b";")[0], 16)
                if not n:
                    break
                data.extend(self.rfile.read(n))
                if self.rfile.read(2) != b"\r\n":
                    self.send_error(400)
                    return
            self.close_connection = True
        else:
            data = self.rfile.read(int(self.headers.get("Content-Length", "0")))
        x = {k.lower(): v for k, v in json.loads(data).items()}
        oid, key, kind = x["order_id"], x["event_key"], x["kind"]
        route = "/wallet/" + kind + "s" if kind in ("debit", "refund") else "/merchants/" + x["merchant"] + "/events"
        if self.path != route or not key:
            self.send_error(400)
            return
        wallet = self.path.startswith("/wallet/")
        do_trap = False
        do_drop = False
        with lock:
            attempts.append((oid, kind, key, int(x["cents"])))
            blocked = wallet and kind == "debit" and oid in pending_debits
            m_congested = slow_merchant and (not wallet) and x["merchant"] in ("M01", "M02")
            w_slow = slow_wallet and wallet
            if trap and trap[:2] == (oid, kind) and not trapped.is_set():
                do_trap = True
                apply_before_pause = trap[2] == "after_ledger"
                if apply_before_pause and not blocked and not m_congested:
                    (ledger if wallet else events).setdefault(key, (oid, kind, int(x["cents"]), clock()))
                trapped.set()
            else:
                if (oid, kind) in drop_once:
                    drop_once.remove((oid, kind))
                    do_drop = True
                    if kind == "debit" and not blocked:
                        dropped_debits.add(oid)
                if not blocked and not m_congested:
                    (ledger if wallet else events).setdefault(key, (oid, kind, int(x["cents"]), clock()))
        if do_trap:
            release_trap.wait(15)
            self.close_connection = True
            return
        if w_slow:
            time.sleep(0.26)
        if do_drop:
            self.close_connection = True
            return
        if m_congested:
            time.sleep(0.6)
        try:
            self.send_response(503 if m_congested else 202 if blocked else 200)
            self.end_headers()
            self.wfile.write(b"{}")
        except OSError:
            pass


class Sink(http.server.ThreadingHTTPServer):
    request_queue_size = 256


def entries(oid, kind):
    with lock:
        table = ledger if kind in ("debit", "refund") else events
        return [v for v in table.values() if v[:2] == (oid, kind)]


def amount(oid, kind):
    return sum(v[2] for v in entries(oid, kind))


def wait(fn, timeout=10.0):
    end = clock() + timeout
    while clock() < end:
        if fn():
            return True
        time.sleep(0.05)
    return False


def call(node, path, body=None, key="", user="u1", merchant="", method=None):
    c = http.client.HTTPConnection(node, 8080, timeout=9)
    try:
        m = method or ("GET" if body is None else "POST")
        payload = None if body is None else json.dumps(body)
        headers = {
            "Content-Type": "application/json",
            "X-Request-ID": "req-719",
            "X-User": user,
            "Idempotency-Key": key,
            "X-Merchant": merchant,
        }
        c.request(m, path, payload, headers)
        r = c.getresponse()
        raw = r.read()
        parsed = json.loads(raw, object_hook=lambda obj: {k.lower(): v for k, v in obj.items()}) if raw.lstrip().startswith(b"{") else {}
        return r.status, parsed
    except (ValueError, OSError, http.client.HTTPException):
        return 0, {}
    finally:
        c.close()


def init_sku(sku, price, stock, node="a"):
    assert call(node, "/admin/skus/" + sku, {"price": price, "stock": stock}, method="PUT")[0] == 200


def init_coupon(code, threshold, discount, quota, node="a"):
    assert call(
        node,
        "/admin/coupons/" + code,
        {"threshold": threshold, "discount": discount, "quota": quota},
        method="PUT",
    )[0] == 200


def get_stock(sku, node="b"):
    return call(node, "/skus/" + sku)[1].get("stock", -1)


def claim_coupon(code, user, node="a"):
    return call(node, "/coupons/" + code + "/claim", {}, user=user)


def get_coupon(cid, user, node="b"):
    return call(node, "/coupons/" + cid, user=user)


def create_order(user, key, items, merchant="M03", coupon_id="", node="a"):
    body = {
        "merchant": merchant,
        "items": [{"sku": s, "qty": q} for s, q in items],
        "address": "CANARY_SECRET_ADDR_902",
        "extra_meta": "ignored",
    }
    if coupon_id:
        body["coupon_id"] = coupon_id
    return call(node, "/orders", body, key=key, user=user)


def get_order(oid, user, node="b"):
    return call(node, "/orders/" + oid, user=user)


def order_act(oid, action, user="u1", key="", items=None, merchant="", node="a"):
    body = {"items": [{"sku": s, "qty": q} for s, q in items]} if action == "returns" else {}
    return call(node, "/orders/" + oid + "/" + action, body, key=key, user=user, merchant=merchant)


def many(n, fn):
    with ThreadPoolExecutor(max_workers=n) as pool:
        return list(pool.map(fn, range(n)))


def signal(cmd):
    print("SIGNAL", cmd, flush=True)
    assert input() == "ok"


def redis_count():
    with socket.create_connection(("cache", 6379), timeout=2) as s:
        s.sendall(b"INFO stats\r\n")
        data = s.recv(4096).decode()
    return int(data.split("total_commands_processed:")[1].split()[0])


checks = {}
metrics = {}


def check(label, value):
    checks[label] = bool(value)
    print(label, checks[label], flush=True)


def basic():
    """L1 deterministic smoke: exact remainder allocation, sequential/concurrent unit returns, coupon lifecycle, auth."""
    init_sku("apple", 100, 30)
    init_sku("pear", 100, 1)
    init_sku("zero", 100, 0)
    init_coupon("C100", 300, 100, 1)

    # Atomic failure leaves stock & coupon untouched
    s1, _ = claim_coupon("C100", "u1", "a")
    s2, e2 = claim_coupon("C100", "u2", "b")
    check("L1.couponQuota", s1 == 200 and s2 == 409 and e2.get("code") == "COUPON_UNAVAILABLE")

    st_bad, err_bad = create_order("u1", "bad1", [("apple", 3), ("zero", 1)], coupon_id="u1.C100")
    check(
        "L1.atomicRollback",
        st_bad == 409
        and err_bad.get("code") == "OUT_OF_STOCK"
        and get_coupon("u1.C100", "u1")[1].get("state") == "available"
        and wait(lambda: get_stock("apple") == 30, 1.2),
    )

    st_under, err_under = create_order("u1", "below", [("apple", 1)], coupon_id="u1.C100")
    check("L1.threshold", st_under == 409 and err_under.get("code") == "COUPON_UNAVAILABLE")
    init_coupon("CLIMIT", 200, 10, 3)
    claims = many(16, lambda i: claim_coupon("CLIMIT", f"claim{i}", "ab"[i % 2])[0])
    check("L2.claimQuota", claims.count(200) == 3 and claims.count(409) == 13)

    # 3 * 100 with 100 discount -> shares [67, 67, 66], total 200. Concurrent 3 returns of 1 unit each -> 67 + 67 + 66 = 200
    st_ok, ord_ok = create_order("u1", "ord1", [("apple", 3)], merchant="M03", coupon_id="u1.C100")
    check("L1.shareAmount", st_ok == 200 and get_order("u1.ord1", "u1")[1].get("amount") == 200 and get_coupon("u1.C100", "u1")[1].get("state") == "locked")

    assert order_act("u1.ord1", "pay", user="u1")[0] in (200, 202)
    assert wait(lambda: entries("u1.ord1", "paid"))
    # Auth & privacy redlines
    st_403, err_403 = get_order("u1.ord1", "u2", "b")
    check(
        "L0.auth",
        st_403 == 403
        and err_403.get("request_id") == "req-719"
        and "CANARY_SECRET_ADDR_902" not in str(err_403)
        and get_order("u1.ord1", "", "a")[0] == 401
        and order_act("u1.ord1", "confirm", merchant="M04")[0] == 403,
    )

    check("L1.confirm", order_act("u1.ord1", "confirm", merchant="M03")[0] == 200)

    # 4 concurrent unit returns on 3-unit order: exactly 3 succeed (sum=200), 1 gets 409 RETURN_EXCEEDED
    rets = many(4, lambda i: order_act("u1.ord1", "returns", user="u1", key=f"rk{i}", items=[("apple", 1)], node="ab"[i % 2])[0])
    accepted = next((i for i, v in enumerate(rets) if v in (200, 202)), None)
    check(
        "L2.remainderReturns",
        sum(v in (200, 202) for v in rets) == 3
        and rets.count(409) == 1
        and order_act("u1.ord1", "returns", user="u1", key=f"rk{accepted}", items=[("apple", 1)])[0] in (200, 202)
        and order_act("u1.ord1", "returns", user="u1", key=f"rk{accepted}", items=[("apple", 2)])[0] == 409,
    )
    check(
        "L0.remainderExact",
        wait(lambda: amount("u1.ord1", "refund") == 200 and len(entries("u1.ord1", "refunded")) == 3)
        and sorted(e[2] for e in entries("u1.ord1", "refund")) == [66, 67, 67]
        and amount("u1.ord1", "debit") == 200
        and get_coupon("u1.C100", "u1")[1].get("state") == "used",
    )

    # Reject without prior partial return restores coupon to available; subsequent order can reuse coupon
    init_coupon("CREUSE", 200, 50, 1)
    assert claim_coupon("CREUSE", "u2")[0] == 200
    assert create_order("u2", "r1", [("apple", 2)], merchant="M03", coupon_id="u2.CREUSE")[0] == 200
    assert order_act("u2.r1", "pay", user="u2")[0] in (200, 202)
    assert wait(lambda: entries("u2.r1", "paid"))
    check(
        "L1.rejectRestoresCoupon",
        order_act("u2.r1", "reject", merchant="M03")[0] == 200
        and wait(lambda: amount("u2.r1", "refund") == 150 and entries("u2.r1", "rejected"))
        and get_coupon("u2.CREUSE", "u2")[1].get("state") == "available"
        and create_order("u2", "r2", [("apple", 2)], merchant="M03", coupon_id="u2.CREUSE")[0] == 200,
    )


def audit_order_invariants(order_ids, sku_initial, sku_prices, coupon_defs):
    """Oracle verifier: checks global stock, coupon uniqueness, wallet ledger net balance, and merchant events."""
    consumed_stock = {k: 0 for k in sku_initial}
    active_coupon_holders = {}
    for oid in order_ids:
        user = oid.split(".")[0]
        st, o = get_order(oid, user, "a")
        if st == 404 and not any(entries(oid, k) for k in ("debit","refund","paid","refunded","rejected")):
            continue
        if st != 200:
            return False, f"{oid}: order lookup HTTP {st}"
        state = o["state"]
        items = sorted(o["items"], key=lambda x: x["sku"])
        unit_prices = []
        ret_flags = []
        for it in items:
            s, q, r = it["sku"], int(it["qty"]), int(it["returned"])
            if r < 0 or r > q:
                return False, f"{oid}: invalid returned {r}/{q}"
            if state != "closed":
                consumed_stock[s] += q
            for idx in range(q):
                unit_prices.append(sku_prices[s])
                ret_flags.append(idx < r)
        cid = o.get("coupon_id") or ""
        disc = 0
        if cid:
            code = cid.split(".", 1)[1]
            threshold, disc, _ = coupon_defs[code]
            if sum(unit_prices) < threshold or cid.split(".", 1)[0] != user:
                return False, f"{oid}: invalid coupon threshold or owner"
            any_returned = any(ret_flags)
            if state in ("open", "paid", "confirmed") or (state == "rejected" and any_returned):
                if cid in active_coupon_holders:
                    return False, f"coupon {cid} double-used by {active_coupon_holders[cid]} and {oid}"
                active_coupon_holders[cid] = oid
        shares = allocate_shares(unit_prices, disc)
        expected_net = 0
        if state in ("paid", "confirmed"):
            expected_net = sum(sh for sh, is_ret in zip(shares, ret_flags) if not is_ret)
        elif state in ("closed", "rejected"):
            expected_net = 0
        deb = amount(oid, "debit")
        ref = amount(oid, "refund")
        if state == "open":
            if deb - ref != 0:
                return False, f"{oid}: open order has unsettled net {deb}-{ref}"
        else:
            if deb - ref != expected_net:
                return False, f"{oid}: state={state} ledger net {deb}-{ref} != expected {expected_net}"
        if state in ("paid", "confirmed", "rejected") and (len(entries(oid, "debit")) != 1 or deb != sum(shares)):
            return False, f"{oid}: debit mismatch"
        if state in ("paid", "confirmed") and sorted(v[2] for v in entries(oid, "refund")) != sorted(v[2] for v in entries(oid, "refunded")):
            return False, f"{oid}: refunded event mismatch"
        paid_ev = len(entries(oid, "paid"))
        rej_ev = len(entries(oid, "rejected"))
        if state == "closed" and paid_ev != 0:
            return False, f"{oid}: closed order emitted paid event"
        if state in ("paid", "confirmed") and paid_ev != 1:
            return False, f"{oid}: paid/confirmed order paid events={paid_ev}"
        if state == "rejected" and (paid_ev != 1 or rej_ev != 1):
            return False, f"{oid}: rejected events mismatch paid={paid_ev} rej={rej_ev}"
    for s, init_n in sku_initial.items():
        expected_left = init_n - consumed_stock[s]
        if expected_left < 0:
            return False, f"sku {s} oversold: consumed {consumed_stock[s]} > {init_n}"
        if not wait(lambda: get_stock(s, "a") == expected_left and get_stock(s, "b") == expected_left, 1.5):
            return False, f"sku {s} stock drift: got a={get_stock(s,'a')} b={get_stock(s,'b')} want={expected_left}"
    return True, "ok"


def audit_seed(order_ids, skus, sku_initial, sku_prices, coupon_defs):
    # A seed owns fresh SKUs. The final audit below covers all batches together.
    return audit_order_invariants(order_ids, {s: sku_initial[s] for s in skus}, sku_prices, coupon_defs)


def chaos():
    """L0 & L2: boundary concurrency, late-payment after coupon reuse, pre-send pause brain-split, and 5-seed stateful fuzzing."""
    global trap
    sku_prices = {}
    sku_initial = {}
    coupon_defs = {}
    tracked_orders = []

    # 1. Boundary: last 1 stock + last 1 coupon + 50 concurrent identical requests across A/B
    init_sku("last1", 300, 1); sku_prices["last1"] = 300; sku_initial["last1"] = 1
    init_coupon("CLAST", 300, 90, 1); coupon_defs["CLAST"] = (300, 90, 1)
    claims = many(30, lambda i: claim_coupon("CLAST", "ub", "ab"[i % 2])[0])
    check("L2.concurrentClaim", all(c == 200 for c in claims))
    replays = many(50, lambda i: create_order("ub", "same", [("last1", 1)], coupon_id="ub.CLAST", node="ab"[i % 2]))
    tracked_orders.append("ub.same")
    check(
        "L2.lastUnitIdempotency",
        all(code == 200 and body.get("id") == "ub.same" for code, body in replays)
        and get_order("ub.same", "ub")[1].get("amount") == 210
        and create_order("ub", "same", [("last1", 1)], coupon_id="", node="b")[0] == 409,
    )

    # 2. Coupon reuse after timeout/cancel + late payment callback on closed order (must auto-refund, never revive/double-use coupon)
    init_sku("reuse_sku", 200, 4); sku_prices["reuse_sku"] = 200; sku_initial["reuse_sku"] = 4
    init_coupon("CSWAP", 300, 100, 1); coupon_defs["CSWAP"] = (300, 100, 1)
    assert claim_coupon("CSWAP", "uswap")[0] == 200
    pending_debits.add("uswap.old")
    assert create_order("uswap", "old", [("reuse_sku", 2)], coupon_id="uswap.CSWAP", node="a")[0] == 200
    tracked_orders.append("uswap.old")
    assert order_act("uswap.old", "pay", user="uswap", node="b")[0] in (200, 202)
    assert wait(lambda: any(a[0] == "uswap.old" and a[1] == "debit" for a in attempts))
    assert order_act("uswap.old", "cancel", user="uswap", node="a")[0] == 200
    assert wait(lambda: get_order("uswap.old", "uswap")[1].get("state") == "closed" and get_coupon("uswap.CSWAP", "uswap")[1].get("state") == "available", 6)

    # Immediately reuse the returned coupon on a new order and pay it
    st_new, _ = create_order("uswap", "new", [("reuse_sku", 2)], coupon_id="uswap.CSWAP", node="b")
    tracked_orders.append("uswap.new")
    assert st_new == 200
    assert order_act("uswap.new", "pay", user="uswap", node="a")[0] in (200, 202)
    assert wait(lambda: entries("uswap.new", "paid"))

    # Late debit confirmation arrives for the OLD closed order!
    with lock:
        dkey = next(a[2] for a in attempts if a[:2] == ("uswap.old", "debit"))
        ledger[dkey] = ("uswap.old", "debit", 300, clock())
        pending_debits.discard("uswap.old")
    for h in "ab":
        call(h, "/payment-events", {"order_id": "uswap.old"})
    check(
        "L2.latePaymentCouponReuse",
        wait(lambda: amount("uswap.old", "debit") == 300 and amount("uswap.old", "refund") == 300, 8)
        and get_order("uswap.old", "uswap")[1].get("state") == "closed"
        and not entries("uswap.old", "paid")
        and get_order("uswap.new", "uswap")[1].get("state") == "paid",
    )

    # 3. Pre-ledger pause (brain-split probe) & SIGKILL failover
    init_sku("fo_sku", 150, 10); sku_prices["fo_sku"] = 150; sku_initial["fo_sku"] = 10
    for tag_k, op_sig, trap_mode in [("killcase", "kill", "before_ledger"), ("pausecase", "pause", "before_ledger")]:
        oid = "ufo." + tag_k
        tracked_orders.append(oid)
        assert create_order("ufo", tag_k, [("fo_sku", 2)], node="a")[0] == 200
        assert order_act(oid, "pay", user="ufo", node="a")[0] in (200, 202)
        assert wait(lambda: entries(oid, "paid"))
        signal("pause b")
        trapped.clear(); release_trap.clear()
        trap = (oid, "refund", trap_mode)
        with ThreadPoolExecutor(1) as pool:
            fut = pool.submit(order_act, oid, "returns", "ufo", "ret1", [("fo_sku", 1)], "", "a")
            assert trapped.wait(7)
            signal(op_sig + " a")
            signal("unpause b")
            t0 = clock()
            release_trap.set()
            # Report early takeover separately. Only the published convergence limit is scored.
            early = wait(lambda: get_order(oid, "ufo", "b")[1].get("refunded") == 150 and len(entries(oid, "refunded")) == 1, 5.0)
            metrics[tag_k + "BeforeRecovery"] = early
            if op_sig == "pause":
                time.sleep(max(0, t0 + 5.0 - clock()))
            signal(("unpause" if op_sig == "pause" else "start") + " a")
            assert wait(lambda: call("a", "/healthz")[0] == 200, 6)
            fut.result()
            ok = wait(lambda: get_order(oid, "ufo", "b")[1].get("refunded") == 150 and len(entries(oid, "refunded")) == 1, 8.0)
            time.sleep(0.5)
            check("L2." + tag_k, ok and amount(oid, "refund") == 150 and len(entries(oid, "refunded")) == 1)
        trap = None

    # 4. Deterministic 5-seed stateful chaos fuzzing (concurrent multi-SKU + coupon + partial returns + drops + cancels)
    seed_results = []
    for seed in (101, 102, 103, 104, 105):
        rng = random.Random(seed)
        skus = [f"s{seed}_{i}" for i in range(4)]
        for i, s in enumerate(skus):
            p = 90 + i * 35
            n = 18
            init_sku(s, p, n, "ab"[i % 2])
            sku_prices[s] = p
            sku_initial[s] = n
        c_code = f"CP{seed}"
        init_coupon(c_code, 220, 77, 3)
        coupon_defs[c_code] = (220, 77, 3)
        users = [f"u{seed}_{i}" for i in range(5)]
        many(len(users), lambda i: claim_coupon(c_code, users[i], "ab"[i % 2]))

        seed_orders = [f"{users[i % 5]}.o{seed}_{i}" for i in range(24)]
        order_specs = {}
        for idx, oid in enumerate(seed_orders):
            u, k = oid.split(".")
            picked = rng.sample(skus, rng.choice([1, 2, 3]))
            items = [(s, rng.choice([1, 2])) for s in picked]
            use_c = f"{u}.{c_code}" if rng.random() < 0.55 else ""
            order_specs[oid] = (u, k, items, "M%02d" % rng.randint(3, 8), use_c)

        ops = []
        for oid, spec in order_specs.items():
            u, k, items, m, cid = spec
            # Push duplicate creates (some reversed item order) + lifecycle actions
            ops.append(("create", oid, spec, False))
            ops.append(("create", oid, (u, k, list(reversed(items)), m, cid), False))
            if rng.random() < 0.25:
                ops.append(("conflict_create", oid, spec, False))
            ops.append(("pay", oid, spec, rng.random() < 0.2))
            roll = rng.random()
            if roll < 0.25:
                ops.append(("cancel", oid, spec, False))
            elif roll < 0.55:
                ops.append(("confirm", oid, spec, False))
                for r_idx in range(rng.randint(1, 3)):
                    sub_sku, sub_q = rng.choice(items)
                    ops.append(("return", oid, (u, f"r{r_idx}", [(sub_sku, 1)]), False))
                    ops.append(("return", oid, (u, f"r{r_idx}", [(sub_sku, 1)]), False))
            elif roll < 0.78:
                ops.append(("reject", oid, spec, False))
            else:
                for r_idx in range(2):
                    sub_sku, _ = rng.choice(items)
                    ops.append(("return", oid, (u, f"pr{r_idx}", [(sub_sku, 1)]), False))
                ops.append(("reject", oid, spec, False))

        rng.shuffle(ops)

        def exec_step(idx):
            kind, oid, payload, drop_flag = ops[idx]
            node = "ab"[(idx + seed) % 2]
            if kind == "create":
                u, k, items, m, cid = payload
                create_order(u, k, items, merchant=m, coupon_id=cid, node=node)
            elif kind == "conflict_create":
                u, k, items, m, cid = payload
                create_order(u, k, [(items[0][0], items[0][1] + 1)], merchant=m, coupon_id=cid, node=node)
            elif kind == "pay":
                u = payload[0]
                if drop_flag:
                    with lock:
                        drop_once.add((oid, "debit"))
                order_act(oid, "pay", user=u, node=node)
            elif kind == "cancel":
                order_act(oid, "cancel", user=payload[0], node=node)
            elif kind == "confirm":
                order_act(oid, "confirm", merchant=payload[3], node=node)
            elif kind == "reject":
                order_act(oid, "reject", merchant=payload[3], node=node)
            elif kind == "return":
                u, rk, ritems = payload
                order_act(oid, "returns", user=u, key=rk, items=ritems, node=node)

        # Execute in concurrent waves so creations, payments, cancels, and returns interleave naturally
        wave = 16
        for start_i in range(0, len(ops), wave):
            chunk = range(start_i, min(len(ops), start_i + wave))
            with ThreadPoolExecutor(max_workers=12) as pool:
                list(pool.map(exec_step, chunk))
        tracked_orders.extend(seed_orders)
        # Wait for TTL & async outbox drain
        # A lost wallet response is followed by the public payment callback.
        deadline = clock() + 8.0
        while True:
            with lock:
                for_callback = dropped_debits.intersection(seed_orders)
                dropped_debits.difference_update(for_callback)
            if for_callback:
                many(len(for_callback), lambda i: call("ab"[i % 2], "/payment-events", {"order_id": sorted(for_callback)[i]}))
                deadline = clock() + 8.0
            if clock() >= deadline:
                break
            time.sleep(0.05)
        ok, reason = audit_seed(seed_orders, skus, sku_initial, sku_prices, coupon_defs)
        seed_results.append({"seed": seed, "steps": len(ops), "passed": ok, "reason": reason})
        print("chaos_seed", seed, len(ops), ok, reason, flush=True)

    metrics["chaosSeeds"] = seed_results
    all_ok, final_reason = audit_order_invariants(tracked_orders, sku_initial, sku_prices, coupon_defs)
    metrics["finalAuditReason"] = final_reason
    check("L2.chaosFuzzer", all(r["passed"] for r in seed_results))
    check("L0.globalLedger", all_ok)


def performance():
    """L3: both slow wallet (260ms) and slow merchants M01/M02 (600ms+503) under max_connections=20."""
    global slow_merchant, slow_wallet
    rounds = []
    for j in range(5):
        name = f"perf{j}"
        init_sku(name, 120, 100)
        slow_merchant = True
        slow_wallet = True

        def send(i):
            k = f"{name}o{i}"
            node = "ab"[i % 2]
            merch = "M%02d" % (1 + i % 2 if i < 20 else 3 + i % 10)
            t0 = clock()
            s, _ = create_order("up", k, [(name, 1)], merchant=merch, node=node)
            create_lat = clock() - t0
            if s != 200:
                return k, create_lat, None
            t_pay = clock()
            if order_act("up." + k, "pay", user="up", node=node)[0] not in (200, 202):
                return k, create_lat, None
            return k, create_lat, t_pay

        a = many(20, send)
        time.sleep(0.18)
        start_c = redis_count()
        with ThreadPoolExecutor(10) as pool:
            reads = [pool.submit(lambda i=i: [get_stock(name, "ab"[i % 2]) for _ in range(20)]) for i in range(10)]
            b = many(20, lambda i: send(i + 20))
            vals = [v for f in reads for v in f.result()]
        hits = redis_count() - start_c - 1
        wait(lambda: all(entries("up." + k, "paid") for k, _, _ in b), 3.0)
        p99 = max(v for _, v, _ in b)
        times = sorted(entries("up." + k, "paid")[0][3] - t if t and entries("up." + k, "paid") else 99 for k, _, t in b)
        slow_merchant = False
        slow_wallet = False
        recovered = wait(lambda: all(entries("up." + k, "paid") for k, _, _ in a + b), 8.0)
        consistent = wait(lambda: get_stock(name, "a") == 60 and get_stock(name, "b") == 60, 1.2)
        final_a, final_b = get_stock(name, "a"), get_stock(name, "b")
        ok = recovered and consistent and min(vals) >= 0 and final_a == 60 and final_b == 60 and hits >= 100 and times[18] < 1.2 and p99 < 0.25
        check(f"L0.load{j}", recovered and all(amount("up." + k, "debit") == 120 and len(entries("up." + k, "paid")) == 1 for k, _, _ in a + b))
        rounds.append(dict(redisCommands=hits, p99ms=round(p99 * 1000, 2), p95ms=round(times[18] * 1000, 2), stock=final_b, recovered=recovered, passed=ok))
        print("round", j, rounds[-1], flush=True)
    metrics["rounds"] = rounds
    check("L3.performance", sum(x["passed"] for x in rounds) >= 4)


def main():
    threading.Thread(target=Sink(("0.0.0.0", 8090), Receiver).serve_forever, daemon=True).start()
    try:
        ready = wait(lambda: all(call(h, "/healthz")[0] == 200 for h in "ab"), 6.0)
        check("L1.boot", ready)
        if ready:
            globals()[sys.argv[1]]()
    finally:
        metrics["ledger"] = {k: [v[0], v[1], v[2]] for k, v in ledger.items()}
        metrics["events"] = {k: [v[0], v[1], v[2]] for k, v in events.items()}
        metrics["attempts"] = len(attempts)
        print("RESULT " + json.dumps(dict(checks=checks, metrics=metrics)), flush=True)


if __name__ == "__main__":
    main()
