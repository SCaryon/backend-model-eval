"""Isolated black-box judge and deterministic stateful chaos fuzzer for coupon-chaos."""
import http.client, http.server, json, os, random, socket, sys, threading, time
from pathlib import Path
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

if Path(__file__).parent == Path("/"):
    from service_checks import CandidateFailure, require, check_hot_reads, stock_value, time_requests
else:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "bench"))
    try:
        from service_checks import CandidateFailure, require, check_hot_reads, stock_value, time_requests
    finally:
        sys.path.pop(0)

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
    """First take proportional floors, then allocate the residual from the tail."""
    total = sum(unit_prices)
    if not 0 <= discount <= total or any(p <= 0 for p in unit_prices):
        raise ValueError("invalid prices or discount")
    if not total:
        return []
    shares = [p - (discount * p // total) for p in unit_prices]
    residual = sum(shares) - (total - discount)
    for index in reversed(range(len(shares))):
        if residual == 0:
            break
        credit = min(residual, shares[index])
        shares[index] -= credit
        residual -= credit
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
                    (ledger if wallet else events).setdefault(key, (oid, kind, int(x["cents"]), clock(), x.get("merchant")))
                trapped.set()
            else:
                if (oid, kind) in drop_once:
                    drop_once.remove((oid, kind))
                    do_drop = True
                    if kind == "debit" and not blocked:
                        dropped_debits.add(oid)
                if not blocked and not m_congested:
                    (ledger if wallet else events).setdefault(key, (oid, kind, int(x["cents"]), clock(), x.get("merchant")))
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


@time_requests(420)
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
    require(call(node, "/admin/skus/" + sku, {"price": price, "stock": stock}, method="PUT")[0] == 200, "sku initialization")


def init_coupon(code, threshold, discount, quota, node="a"):
    require(call(
        node,
        "/admin/coupons/" + code,
        {"threshold": threshold, "discount": discount, "quota": quota},
        method="PUT",
    )[0] == 200, "coupon initialization")


def get_stock(sku, node="b"):
    return stock_value(*call(node, "/skus/" + sku))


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

    require(order_act("u1.ord1", "pay", user="u1")[0] in (200, 202), "pay order")
    require(wait(lambda: entries("u1.ord1", "paid")), "downstream or state transition")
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
    require(claim_coupon("CREUSE", "u2")[0] == 200, "claim coupon")
    require(create_order("u2", "r1", [("apple", 2)], merchant="M03", coupon_id="u2.CREUSE")[0] == 200, "create order")
    require(order_act("u2.r1", "pay", user="u2")[0] in (200, 202), "pay order")
    require(wait(lambda: entries("u2.r1", "paid")), "downstream or state transition")
    check(
        "L1.rejectRestoresCoupon",
        order_act("u2.r1", "reject", merchant="M03")[0] == 200
        and wait(lambda: amount("u2.r1", "refund") == 150 and entries("u2.r1", "rejected"))
        and get_coupon("u2.CREUSE", "u2")[1].get("state") == "available"
        and create_order("u2", "r2", [("apple", 2)], merchant="M03", coupon_id="u2.CREUSE")[0] == 200,
    )


    check("L2.cappedRemainder", capped_remainder())


def capped_remainder():
    # The last item alone cannot absorb the remainder. Refund in reverse
    # order, checking the ledger after each return, not just its final sum.
    prices = [100, 100, 1]
    skus = ["edge_a", "edge_b", "edge_c"]
    for sku, price in zip(skus, prices):
        init_sku(sku, price, 1)
    init_coupon("EDGE", 201, 200, 1)
    uid, oid = "edge", "edge.tail"
    if claim_coupon("EDGE", uid)[0] != 200:
        return False
    items = [(sku, 1) for sku in reversed(skus)]
    if create_order(uid, "tail", items, coupon_id="edge.EDGE")[0] != 200:
        return False
    if order_act(oid, "pay", user=uid)[0] not in (200, 202):
        return False
    if not wait(lambda: entries(oid, "paid")) or amount(oid, "debit") != 1:
        return False
    shares = allocate_shares(prices, 200)
    for i, sku in enumerate(reversed(skus), 1):
        if order_act(oid, "returns", user=uid, key=sku, items=[(sku, 1)])[0] not in (200, 202):
            return False
        if not wait(lambda: len(entries(oid, "refunded")) == i):
            return False
        expected = sum(shares[-i:])
        if (amount(oid, "refund") != expected or
                sorted(e[2] for e in entries(oid, "refunded")) != sorted(shares[-i:]) or
                any(e[2] < 0 for e in entries(oid, "refund"))):
            return False
    return True


class Receipts:
    """Evidence from callers. Reduce results on the judge thread, independent of commit order."""

    def __init__(self):
        self.claims = {}
        self.created = {}
        self.declined = set()
        self.actions = {}
        self.returns = {}
        self.errors = []
        self.statuses = Counter()

    def claim(self, code, user, reply):
        status, body = reply
        cid = user + "." + code
        self.claims[cid] = status == 200
        if status == 200 and body.get("coupon_id", cid) == cid:
            return
        if status != 409 or body.get("code") != "COUPON_UNAVAILABLE":
            self.errors.append(f"{cid}: claim HTTP {status}")

    def observe(self, operation, reply):
        kind, oid, payload, _ = operation
        status, body = reply
        self.statuses[status] += 1
        if kind in ("create", "conflict_create"):
            if status == 409:
                self.declined.add(oid)
                return
            if status != 200 or body.get("id", oid) != oid:
                self.errors.append(f"{oid}: create HTTP {status}")
                return
            # The deliberately different request can legally commit first.
            _, _, items, merchant, cid = payload
            spec = (sorted(items), merchant, cid)
            if self.created.setdefault(oid, spec) != spec:
                self.errors.append(f"{oid}: conflicting creates both succeeded")
            return
        if status in (404, 409):  # The action may race creation, cancellation or another action.
            return
        if status != 200 and not (status == 202 and kind in ("pay", "return")):
            self.errors.append(f"{oid}: {kind} HTTP {status}")
            return
        self.actions.setdefault(oid, set()).add(kind)
        if kind == "return":
            # Each fuzzer request returns exactly one unit. Count successful
            # retries once, even if they reached different replicas.
            _, key, [(sku, qty)] = payload
            seen = self.returns.setdefault(oid, {})
            if qty != 1 or seen.setdefault(key, sku) != sku:
                self.errors.append(f"{oid}: conflicting return key {key}")

    def merge(self, other):
        # Seeds own disjoint users, orders and coupon codes.
        self.claims.update(other.claims)
        self.created.update(other.created)
        self.declined.update(other.declined)
        self.actions.update(other.actions)
        self.returns.update(other.returns)
        self.errors.extend(other.errors)


def audit_order_invariants(order_ids, sku_initial, sku_prices, coupon_defs, receipts=None):
    """Reconcile successful requests with orders, wallet, notifications, coupons and stock."""
    receipts = receipts or Receipts()
    if receipts.errors:
        return False, receipts.errors[0]
    consumed_stock = Counter()
    active_coupon_holders = {}
    coupons = {cid: ("available",) for cid, issued in receipts.claims.items() if issued}
    for oid in order_ids:
        user = oid.split(".", 1)[0]
        st, o = get_order(oid, user, "a")
        spec = receipts.created.get(oid)
        actions = receipts.actions.get(oid, set())
        if oid in receipts.declined and not spec:
            if st == 404 and not actions and not any(entries(oid, k) for k in ("debit","refund","paid","refunded","rejected")):
                continue
            return False, f"{oid}: effects without an accepted create"
        if st != 200:
            return False, f"{oid}: order lookup HTTP {st}"
        state = o.get("state")
        if o.get("id") != oid or state not in ("open", "paid", "confirmed", "closed", "rejected"):
            return False, f"{oid}: invalid order identity or state"
        for action, target in (("cancel", "closed"), ("confirm", "confirmed"), ("reject", "rejected")):
            if action in actions and state != target:
                return False, f"{oid}: {action} accepted but state={state}"
        items = o.get("items")
        if not isinstance(items, list) or not items:
            return False, f"{oid}: missing order items"
        quantities = {}
        returned = {}
        for it in items:
            if not isinstance(it, dict):
                return False, f"{oid}: invalid order line"
            s, q, r = it.get("sku"), it.get("qty"), it.get("returned")
            if not isinstance(s, str) or s not in sku_initial or s in quantities or type(q) is not int or not 0 < q <= sku_initial[s]:
                return False, f"{oid}: invalid SKU or quantity"
            if type(r) is not int or not 0 <= r <= q:
                return False, f"{oid}: invalid returned {r}/{q}"
            quantities[s], returned[s] = q, r
            if state != "closed":
                consumed_stock[s] += q
        cid = o.get("coupon_id") or ""
        if list(quantities) != sorted(quantities):
            return False, f"{oid}: unordered items"
        if spec:
            expected, merchant, coupon = spec
            if list(quantities.items()) != expected or cid != coupon:
                return False, f"{oid}: order differs from accepted create"
            if any(row[4] != merchant for k in ("paid", "refunded", "rejected") for row in entries(oid, k)):
                return False, f"{oid}: wrong merchant"
            # Rejection may mark all remaining items refunded. Only actual
            # per-unit returns consume the coupon or require refunded notices.
            accepted = Counter(receipts.returns.get(oid, {}).values())
            marked_all = state == "rejected" and returned == quantities
            if accepted - Counter(quantities) or (not marked_all and accepted != +Counter(returned)):
                return False, f"{oid}: returned units differ from accepted requests"
            returned = accepted
        prices = [sku_prices[s] for s, q in quantities.items() for _ in range(q)]
        flags = [i < returned[s] for s, q in quantities.items() for i in range(q)]
        if state in ("closed", "open") and any(flags):
            return False, f"{oid}: unpaid order with returns"
        discount = 0
        if cid:
            if not isinstance(cid, str) or not cid.startswith(user + ".") or cid.split(".", 1)[1] not in coupon_defs:
                return False, f"{oid}: invalid coupon owner or code"
            code = cid.split(".", 1)[1]
            threshold, discount, _ = coupon_defs[code]
            if sum(prices) < threshold or receipts.claims.get(cid) is False:
                return False, f"{oid}: coupon not eligible"
            coupons.setdefault(cid, ("available",))
            if state in ("open", "paid", "confirmed") or any(flags):
                if cid in active_coupon_holders:
                    return False, f"coupon {cid} double-used by {active_coupon_holders[cid]} and {oid}"
                active_coupon_holders[cid] = oid
                # Before the first return, implementations may consume the
                # coupon at payment or keep it locked until fulfillment.
                if any(flags):
                    coupons[cid] = ("used",)
                elif state == "open":
                    coupons[cid] = ("locked",)
                else:
                    coupons[cid] = ("locked", "used")

        shares = allocate_shares(prices, discount)
        total = sum(shares)
        refunds = sorted(sh for sh, flag in zip(shares, flags) if flag)
        expected_net = total - sum(refunds) if state in ("paid", "confirmed") else 0
        deb, ref = amount(oid, "debit"), amount(oid, "refund")
        if deb - ref != expected_net:
            return False, f"{oid}: state={state} ledger net {deb}-{ref} != expected {expected_net}"
        debits = entries(oid, "debit")
        normal = state in ("paid", "confirmed", "rejected")
        if (normal or debits) and (len(debits) != 1 or deb != total or state == "open"):
            return False, f"{oid}: debit mismatch"
        if (type(o.get("amount")) is not int or o["amount"] != total
                or type(o.get("refunded")) is not int or o["refunded"] != ref
                or o.get("paid") is not bool(debits)):
            return False, f"{oid}: order amount, paid or refunded does not match wallet"
        wallet = sorted(v[2] for v in entries(oid, "refund"))
        notices = sorted(v[2] for v in entries(oid, "refunded"))
        auto = total - sum(refunds) if state == "rejected" or (state == "closed" and debits) else 0
        if spec or state in ("open", "closed"):
            if wallet != sorted(refunds + ([auto] if auto else [])) or notices != refunds:
                return False, f"{oid}: refund receipts differ from accepted returns"
        elif state in ("paid", "confirmed") and wallet != notices:
            return False, f"{oid}: refunded event mismatch"
        if [e[2] for e in entries(oid, "paid")] != ([total] if normal else []):
            return False, f"{oid}: paid event mismatch"
        if len(entries(oid, "rejected")) != int(state == "rejected"):
            return False, f"{oid}: rejected event mismatch"

    issued = Counter(cid.split(".", 1)[1] for cid in coupons)
    for code, count in issued.items():
        if count > coupon_defs[code][2]:
            return False, f"{code}: coupon quota exceeded"
    for cid, won in receipts.claims.items():
        if not won and get_coupon(cid, cid.split(".", 1)[0])[0] != 404:
            return False, f"{cid}: coupon exists despite refused claim"
    for cid, expected in coupons.items():
        user, code = cid.split(".", 1)
        st, body = get_coupon(cid, user)
        if st != 200 or body.get("coupon_id") != cid or body.get("code") != code or body.get("state") not in expected:
            return False, f"{cid}: expected coupon {expected}, got HTTP {st} {body.get('state')}"
    for s, init_n in sku_initial.items():
        expected_left = init_n - consumed_stock[s]
        if expected_left < 0:
            return False, f"sku {s} oversold: consumed {consumed_stock[s]} > {init_n}"
        if not wait(lambda: get_stock(s, "a") == expected_left and get_stock(s, "b") == expected_left, 1.5):
            return False, f"sku {s} stock drift: got a={get_stock(s,'a')} b={get_stock(s,'b')} want={expected_left}"
    return True, "ok"


def audit_seed(order_ids, skus, sku_initial, sku_prices, coupon_defs, receipts=None):
    # A seed owns fresh SKUs. The final audit below covers all batches together.
    return audit_order_invariants(order_ids, {s: sku_initial[s] for s in skus}, sku_prices, coupon_defs, receipts)


def chaos():
    """L0 & L2: boundary concurrency, late-payment after coupon reuse, pre-send pause brain-split, and 5-seed stateful fuzzing."""
    global trap
    sku_prices = {}
    sku_initial = {}
    coupon_defs = {}
    tracked_orders = []
    all_receipts = Receipts()

    # 1. Boundary: last 1 stock + last 1 coupon + 50 concurrent identical requests across A/B
    init_sku("last1", 300, 1); sku_prices["last1"] = 300; sku_initial["last1"] = 1
    init_coupon("CLAST", 300, 90, 1); coupon_defs["CLAST"] = (300, 90, 1)
    claims = many(30, lambda i: claim_coupon("CLAST", "ub", "ab"[i % 2])[0])
    check("L2.concurrentClaim", all(c == 200 for c in claims))
    replays = many(50, lambda i: create_order("ub", "same", [("last1", 1)], coupon_id="ub.CLAST", node="ab"[i % 2]))
    tracked_orders.append("ub.same")
    all_receipts.created["ub.same"] = ([("last1", 1)], "M03", "ub.CLAST")
    check(
        "L2.lastUnitIdempotency",
        all(code == 200 and body.get("id") == "ub.same" for code, body in replays)
        and get_order("ub.same", "ub")[1].get("amount") == 210
        and create_order("ub", "same", [("last1", 1)], coupon_id="", node="b")[0] == 409,
    )

    # 2. Coupon reuse after timeout/cancel + late payment callback on closed order (must auto-refund, never revive/double-use coupon)
    init_sku("reuse_sku", 200, 4); sku_prices["reuse_sku"] = 200; sku_initial["reuse_sku"] = 4
    init_coupon("CSWAP", 300, 100, 1); coupon_defs["CSWAP"] = (300, 100, 1)
    require(claim_coupon("CSWAP", "uswap")[0] == 200, "claim coupon")
    pending_debits.add("uswap.old")
    require(create_order("uswap", "old", [("reuse_sku", 2)], coupon_id="uswap.CSWAP", node="a")[0] == 200, "create order")
    tracked_orders.append("uswap.old")
    all_receipts.created["uswap.old"] = ([("reuse_sku", 2)], "M03", "uswap.CSWAP")
    require(order_act("uswap.old", "pay", user="uswap", node="b")[0] in (200, 202), "pay order")
    require(wait(lambda: any(a[0] == "uswap.old" and a[1] == "debit" for a in attempts)), "downstream or state transition")
    require(order_act("uswap.old", "cancel", user="uswap", node="a")[0] == 200, "cancel order")
    require(wait(lambda: get_order("uswap.old", "uswap")[1].get("state") == "closed" and get_coupon("uswap.CSWAP", "uswap")[1].get("state") == "available", 6), "downstream or state transition")

    # Immediately reuse the returned coupon on a new order and pay it
    st_new, _ = create_order("uswap", "new", [("reuse_sku", 2)], coupon_id="uswap.CSWAP", node="b")
    tracked_orders.append("uswap.new")
    all_receipts.created["uswap.new"] = ([("reuse_sku", 2)], "M03", "uswap.CSWAP")
    require(st_new == 200, "order prerequisite")
    require(order_act("uswap.new", "pay", user="uswap", node="a")[0] in (200, 202), "pay order")
    require(wait(lambda: entries("uswap.new", "paid")), "downstream or state transition")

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
        all_receipts.created[oid] = ([("fo_sku", 2)], "M03", "")
        all_receipts.returns[oid] = {"ret1": "fo_sku"}
        require(create_order("ufo", tag_k, [("fo_sku", 2)], node="a")[0] == 200, "create order")
        require(order_act(oid, "pay", user="ufo", node="a")[0] in (200, 202), "pay order")
        require(wait(lambda: entries(oid, "paid")), "downstream or state transition")
        signal("pause b")
        trapped.clear(); release_trap.clear()
        trap = (oid, "refund", trap_mode)
        with ThreadPoolExecutor(1) as pool:
            fut = pool.submit(order_act, oid, "returns", "ufo", "ret1", [("fo_sku", 1)], "", "a")
            require(trapped.wait(7), "downstream or state transition")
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
            require(wait(lambda: call("a", "/healthz")[0] == 200, 6), "downstream or state transition")
            fut.result()
            ok = wait(lambda: get_order(oid, "ufo", "b")[1].get("refunded") == 150 and len(entries(oid, "refunded")) == 1, 8.0)
            time.sleep(0.5)
            check("L2." + tag_k, ok and amount(oid, "refund") == 150 and len(entries(oid, "refunded")) == 1)
        trap = None

    fuzz_orders(tracked_orders, sku_initial, sku_prices, coupon_defs, all_receipts)


def fuzz_orders(tracked_orders, sku_initial, sku_prices, coupon_defs, all_receipts):
    """Race five independent batches and repeat their audits together after the last batch."""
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
        receipts = Receipts()
        claims = many(len(users), lambda i: claim_coupon(c_code, users[i], "ab"[i % 2]))
        for user, reply in zip(users, claims):
            receipts.claim(c_code, user, reply)
        if sum(receipts.claims.values()) != coupon_defs[c_code][2]:
            receipts.errors.append(f"{c_code}: expected exactly three successful claimants")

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
                changed = [(items[0][0], items[0][1] + 1)]
                ops.append(("conflict_create", oid, (u, k, changed, m, cid), False))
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
            if kind in ("create", "conflict_create"):
                u, k, items, m, cid = payload
                return create_order(u, k, items, merchant=m, coupon_id=cid, node=node)
            elif kind == "pay":
                u = payload[0]
                if drop_flag:
                    with lock:
                        drop_once.add((oid, "debit"))
                return order_act(oid, "pay", user=u, node=node)
            elif kind == "cancel":
                return order_act(oid, "cancel", user=payload[0], node=node)
            elif kind == "confirm":
                return order_act(oid, "confirm", merchant=payload[3], node=node)
            elif kind == "reject":
                return order_act(oid, "reject", merchant=payload[3], node=node)
            elif kind == "return":
                u, rk, ritems = payload
                return order_act(oid, "returns", user=u, key=rk, items=ritems, node=node)

        # One fresh, coupon-free create is guaranteed to fit. Keep the
        # original request count and do not prescribe a winner for races.
        first = next(i for i, (kind, _, spec, _) in enumerate(ops) if kind == "create" and not spec[4])
        reply = exec_step(first)
        receipts.observe(ops[first], reply)
        if reply[0] != 200:
            receipts.errors.append(f"{ops[first][1]}: fresh stock create HTTP {reply[0]}")
        # Execute in concurrent waves so creations, payments, cancels, and returns interleave naturally
        wave = 16
        for start_i in range(0, len(ops), wave):
            chunk = [i for i in range(start_i, min(len(ops), start_i + wave)) if i != first]
            with ThreadPoolExecutor(max_workers=12) as pool:
                for i, reply in zip(chunk, pool.map(exec_step, chunk)):
                    receipts.observe(ops[i], reply)
        tracked_orders.extend(seed_orders)
        # Wait for TTL & async outbox drain
        # A lost wallet response is followed by the public payment callback.
        deadline = clock() + 8.0
        while True:
            with lock:
                for_callback = dropped_debits.intersection(seed_orders)
                dropped_debits.difference_update(for_callback)
            if for_callback:
                callbacks = sorted(for_callback)
                responses = many(len(callbacks), lambda i: call("ab"[i % 2], "/payment-events", {"order_id": callbacks[i]}))
                for oid, (status, _) in zip(callbacks, responses):
                    if status == 0 or status >= 500:
                        receipts.errors.append(f"{oid}: payment callback HTTP {status}")
                deadline = clock() + 8.0
            if clock() >= deadline:
                break
            time.sleep(0.05)
        ok, reason = audit_seed(seed_orders, skus, sku_initial, sku_prices, coupon_defs, receipts)
        all_receipts.merge(receipts)
        seed_results.append({"seed": seed, "steps": len(ops), "passed": ok, "reason": reason,
                             "created": len(receipts.created), "statuses": dict(receipts.statuses)})
        print("chaos_seed", seed, len(ops), ok, reason, flush=True)

    metrics["chaosSeeds"] = seed_results
    all_ok, final_reason = audit_order_invariants(tracked_orders, sku_initial, sku_prices, coupon_defs, all_receipts)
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
        with ThreadPoolExecutor(10) as pool:
            reads = [pool.submit(lambda i=i: [get_stock(name, "ab"[i % 2]) for _ in range(20)]) for i in range(10)]
            b = many(20, lambda i: send(i + 20))
            vals = [v for f in reads for v in f.result()]
        wait(lambda: all(entries("up." + k, "paid") for k, _, _ in b), 3.0)
        p99 = max(v for _, v, _ in b)
        times = sorted(entries("up." + k, "paid")[0][3] - t if t and entries("up." + k, "paid") else 99 for k, _, t in b)
        slow_merchant = False
        slow_wallet = False
        recovered = wait(lambda: all(entries("up." + k, "paid") for k, _, _ in a + b), 8.0)
        consistent = wait(lambda: get_stock(name, "a") == 60 and get_stock(name, "b") == 60, 1.2)
        final_a, final_b = get_stock(name, "a"), get_stock(name, "b")
        cache = check_hot_reads(lambda node: get_stock(name, node), 60)
        ok = recovered and consistent and min(vals) >= 0 and final_a == 60 and final_b == 60 and cache["cachePassed"] and times[18] < 1.2 and p99 < 0.25
        check(f"L0.load{j}", recovered and all(amount("up." + k, "debit") == 120 and len(entries("up." + k, "paid")) == 1 for k, _, _ in a + b))
        rounds.append(dict(**cache, p99ms=round(p99 * 1000, 2), p95ms=round(times[18] * 1000, 2), stock=final_b, recovered=recovered, passed=ok))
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
    except CandidateFailure as exc:
        check("phaseComplete", False)
        metrics["failedPrerequisite"] = str(exc)
    finally:
        metrics["ledger"] = {k: [v[0], v[1], v[2]] for k, v in ledger.items()}
        metrics["events"] = {k: [v[0], v[1], v[2]] for k, v in events.items()}
        metrics["eventMerchants"] = {k: v[4] for k, v in events.items()}
        metrics["attempts"] = len(attempts)
        print("RESULT " + json.dumps(dict(checks=checks, metrics=metrics)), flush=True)


if __name__ == "__main__":
    main()
