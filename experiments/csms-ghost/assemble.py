"""Deterministically assemble starter.zip and manifest.json for csms-ghost
by taking the clean 24k-line headless-csms baseline and injecting the 3-layer
interlocking concurrency/cross-order/backpressure bugs (all 14 existing test suites still pass!).
"""
from __future__ import annotations
import hashlib, json, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
CLEAN_BASE = HERE.parent / "csms-parking" / "starter.zip"


def sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def replace_exact(src: str, old: str, new: str, label: str) -> str:
    assert old in src, f"injection anchor missing for {label}"
    assert src.count(old) == 1, f"injection anchor ambiguous for {label}"
    return src.replace(old, new, 1)


def inject_faults(entries: dict[str, bytes]) -> None:
    # Layer 1 (internal/ocpi/client/client.go):
    # Pooled bytes.Buffer returned on early ctx cancellation while detached HTTP goroutine still reads raw slice.
    cli = entries["internal/ocpi/client/client.go"].decode()
    cli = replace_exact(
        cli,
        '\t"net/http"\n\t"time"\n',
        '\t"net/http"\n\t"sync"\n\t"time"\n',
        "client.go imports",
    )
    cli = replace_exact(
        cli,
        "const maxResponseBytes = 4 << 20\n",
        "const maxResponseBytes = 4 << 20\n\nvar payloadPool = sync.Pool{\n\tNew: func() any { return bytes.NewBuffer(make([]byte, 0, 1024)) },\n}\n",
        "client.go pool decl",
    )
    cli = replace_exact(
        cli,
        """\tvar raw []byte
\tif body != nil {
\t\tb, err := json.Marshal(body)
\t\tif err != nil {
\t\t\treturn nil, fmt.Errorf("ocpi: encoding %s body: %w", method, err)
\t\t}
\t\traw = b
\t}""",
        """\tvar raw []byte
\tif body != nil {
\t\tbuf := payloadPool.Get().(*bytes.Buffer)
\t\tbuf.Reset()
\t\tdefer func() {
\t\t\tbuf.Reset()
\t\t\tpayloadPool.Put(buf)
\t\t}()
\t\tenc := json.NewEncoder(buf)
\t\tenc.SetEscapeHTML(false)
\t\tif err := enc.Encode(body); err != nil {
\t\t\treturn nil, fmt.Errorf("ocpi: encoding %s body: %w", method, err)
\t\t}
\t\traw = bytes.TrimRight(buf.Bytes(), "\\n")
\t}""",
        "client.go Do pooled encode",
    )
    cli = replace_exact(
        cli,
        """\treq, err := http.NewRequestWithContext(ctx, method, url, reader)""",
        """\treq, err := http.NewRequest(method, url, reader)""",
        "client.go detached NewRequest",
    )
    cli = replace_exact(
        cli,
        """\tstart := time.Now()
\tresp, err := c.http.Do(req)""",
        """\tstart := time.Now()
\ttype doRes struct {
\t\tresp *http.Response
\t\terr  error
\t}
\tch := make(chan doRes, 1)
\tgo func() {
\t\tr, e := c.http.Do(req)
\t\tch <- doRes{r, e}
\t}()
\tvar resp *http.Response
\tselect {
\tcase res := <-ch:
\t\tresp, err = res.resp, res.err
\tcase <-ctx.Done():
\t\terr = ctx.Err()
\t}""",
        "client.go detached select timeout",
    )
    entries["internal/ocpi/client/client.go"] = cli.encode()

    # Layer 2 (internal/core/service.go + internal/core/sessions.go):
    # Shared resolvedToken struct slot across concurrent sessions + shallow Session.clone() pointer/slice aliasing.
    svc = entries["internal/core/service.go"].decode()
    svc = replace_exact(
        svc,
        "\tgrants   []*grant\n\tresolver TokenResolver\n",
        "\tgrants        []*grant\n\tresolver      TokenResolver\n\tresolvedToken CdrToken\n",
        "service.go resolvedToken slot",
    )
    entries["internal/core/service.go"] = svc.encode()

    ses = entries["internal/core/sessions.go"].decode()
    ses = replace_exact(
        ses,
        """func (s Session) clone() Session {
\tout := s
\tif s.Token != nil {
\t\tt := *s.Token
\t\tout.Token = &t
\t}
\tout.Periods = make([]SessionPeriod, len(s.Periods))
\tfor i, p := range s.Periods {
\t\tout.Periods[i] = SessionPeriod{Start: p.Start, Dimensions: append([]Dimension(nil), p.Dimensions...)}
\t}
\treturn out
}""",
        """func (s Session) clone() Session {
\tout := s
\tif len(s.Periods) > 0 {
\t\tout.Periods = s.Periods[:len(s.Periods)]
\t}
\treturn out
}""",
        "sessions.go shallow clone",
    )
    ses = replace_exact(
        ses,
        """\tif se.Token == nil && s.resolver != nil {
\t\tif t, method, ok := s.resolver(tx.IDTag); ok {
\t\t\tse.Token, se.AuthMethod = &t, method
\t\t}
\t}""",
        """\tif se.Token == nil && s.resolver != nil {
\t\tif t, method, ok := s.resolver(tx.IDTag); ok {
\t\t\ts.resolvedToken = t
\t\t\tse.Token, se.AuthMethod = &s.resolvedToken, method
\t\t}
\t}""",
        "sessions.go shared resolvedToken pointer",
    )
    entries["internal/core/sessions.go"] = ses.encode()

    # Layer 3 (internal/ocpi/sessions/sessions.go + internal/core/event.go + internal/core/persist.go):
    # Global Sender.mu held across slow HTTP Put/Patch -> stalls subscribe() -> triggers ocpi-* bus backpressure
    # + persist() holds s.mu.RLock() across slow disk store.Update(), stalling charger OCPP hot path.
    ocpi_ses = entries["internal/ocpi/sessions/sessions.go"].decode()
    ocpi_ses = replace_exact(
        ocpi_ses,
        """\tmethod := "PATCH"
\tvar err error
\tif w.put {
\t\t_, err = s.opts.Registration.Client().Patch(rctx, target, patchOf(se, w.sentPeriods, w.sentStart))
\t} else {
\t\tmethod = "PUT"
\t\t_, err = s.opts.Registration.Client().Put(rctx, target, putOf(cfg, se))
\t}""",
        """\tmethod := "PATCH"
\tvar err error
\ts.mu.Lock()
\tif w.put {
\t\t_, err = s.opts.Registration.Client().Patch(rctx, target, patchOf(se, w.sentPeriods, w.sentStart))
\t} else {
\t\tmethod = "PUT"
\t\t_, err = s.opts.Registration.Client().Put(rctx, target, putOf(cfg, se))
\t}
\ts.mu.Unlock()""",
        "ocpi/sessions/sessions.go global mu around HTTP",
    )
    entries["internal/ocpi/sessions/sessions.go"] = ocpi_ses.encode()

    ev = entries["internal/core/event.go"].decode()
    ev = replace_exact(
        ev,
        "\ts := &subscriber{name: name, ch: make(chan Event, subscriberBuffer)}",
        '\tbufCap := subscriberBuffer\n\tif len(name) >= 5 && name[:5] == "ocpi-" {\n\t\tbufCap = 4\n\t}\n\ts := &subscriber{name: name, ch: make(chan Event, bufCap)}',
        "event.go ocpi small subscriberBuffer",
    )
    ev = replace_exact(
        ev,
        """// Publishing never blocks. A subscriber that stops reading — a TUI stuck
// mid-render, a push client waiting on a dead backend — loses events and has
// its drop counter incremented; it must not be able to stall the WebSocket
// reader that is publishing.""",
        """// TUI and log subscribers drop immediately when full; OCPI replication
// subscribers get a brief backpressure window before falling back to drops.""",
        "event.go comment update",
    )
    ev = replace_exact(
        ev,
        """\tfor s := range b.subs {
\t\tselect {
\t\tcase s.ch <- e:
\t\tdefault:
\t\t\ts.drops.Add(1)
\t\t}
\t}""",
        """\tfor s := range b.subs {
\t\tselect {
\t\tcase s.ch <- e:
\t\tdefault:
\t\t\tif len(s.name) >= 5 && s.name[:5] == "ocpi-" {
\t\t\t\ttm := time.NewTimer(35 * time.Millisecond)
\t\t\t\tselect {
\t\t\t\tcase s.ch <- e:
\t\t\t\t\ttm.Stop()
\t\t\t\tcase <-tm.C:
\t\t\t\t\ts.drops.Add(1)
\t\t\t\t}
\t\t\t} else {
\t\t\t\ts.drops.Add(1)
\t\t\t}
\t\t}
\t}""",
        "event.go ocpi backpressure stall",
    )
    entries["internal/core/event.go"] = ev.encode()

    per = entries["internal/core/persist.go"].decode()
    per = replace_exact(
        per,
        """\ts.mu.RLock()
\treservations, transactions := s.persistableLocked()
\tnextReservation, nextTransaction, nextRemoteStart := s.nextReservationID, s.nextTransactionID, s.nextRemoteStartID
\tnextProfile := s.nextChargingProfileID
\tsessions := s.persistableSessionsLocked()
\ttokens := s.persistableTokensLocked()
\tcdrs := s.persistableCDRsLocked()
\tprofiles := make([]state.ChargingProfile, 0, len(s.profiles))
\tfor _, p := range s.profiles {
\t\tprofiles = append(profiles, profileToState(p))
\t}
\ts.mu.RUnlock()""",
        """\ts.mu.RLock()
\tdefer s.mu.RUnlock()
\treservations, transactions := s.persistableLocked()
\tnextReservation, nextTransaction, nextRemoteStart := s.nextReservationID, s.nextTransactionID, s.nextRemoteStartID
\tnextProfile := s.nextChargingProfileID
\tsessions := s.persistableSessionsLocked()
\ttokens := s.persistableTokensLocked()
\tcdrs := s.persistableCDRsLocked()
\tprofiles := make([]state.ChargingProfile, 0, len(s.profiles))
\tfor _, p := range s.profiles {
\t\tprofiles = append(profiles, profileToState(p))
\t}""",
        "persist.go hold RLock across store.Update",
    )
    entries["internal/core/persist.go"] = per.encode()


def build() -> None:
    assert CLEAN_BASE.is_file(), f"missing clean base {CLEAN_BASE}"
    entries: dict[str, bytes] = {}
    with zipfile.ZipFile(CLEAN_BASE) as zf:
        for name in zf.namelist():
            if not name.endswith("/"):
                entries[name] = zf.read(name)

    entries["TASK.md"] = (HERE / "TASK.md").read_bytes()
    entries["BOUNDS.md"] = (HERE / "BOUNDS.md").read_bytes()
    inject_faults(entries)

    out_zip = HERE / "starter.zip"
    with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for rel in sorted(entries):
            zi = zipfile.ZipInfo(rel, date_time=(2026, 1, 1, 0, 0, 0))
            zi.external_attr = 0o644 << 16
            zf.writestr(zi, entries[rel], compress_type=zipfile.ZIP_DEFLATED)

    protected: dict[str, str] = {}
    vendor_hashes: list[str] = []
    for rel, raw in sorted(entries.items()):
        if rel in ("TASK.md", "BOUNDS.md", "go.mod", "go.sum") or rel.endswith("_test.go"):
            protected[rel] = sha256_bytes(raw)
        elif rel.startswith("vendor/"):
            vendor_hashes.append(f"{rel}:{sha256_bytes(raw)}")

    vendor_tree_sha = sha256_bytes("\n".join(vendor_hashes).encode())
    manifest = {
        "task": "csms-ghost",
        "module": "github.com/wolffseb/cli-cpms",
        "starterSha256": sha256_bytes(out_zip.read_bytes()),
        "oracleSha256": sha256_bytes((HERE / "oracle_test.go.txt").read_bytes()),
        "vendorFileCount": len(vendor_hashes),
        "vendorTreeSha256": vendor_tree_sha,
        "protected": protected,
    }
    (HERE / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    print("Assembled csms-ghost starter.zip:", manifest["starterSha256"])


if __name__ == "__main__":
    build()
