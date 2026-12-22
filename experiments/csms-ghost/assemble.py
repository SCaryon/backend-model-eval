"""Deterministically assemble starter.zip and manifest.json for csms-ghost.
Injects seamless, comment-consistent 3-layer concurrency/cross-order/lock-contention faults
into the 24k-line headless-csms baseline (all 14 existing 5,237-line test suites still pass 100%).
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
    # Pooled bytes.Buffer returned on early ctx timeout while detached HTTP goroutine still queues/reads raw slice.
    cli = entries["internal/ocpi/client/client.go"].decode()
    cli = replace_exact(
        cli,
        '\t"net/http"\n\t"time"\n',
        '\t"net/http"\n\t"sync"\n\t"time"\n',
        "client.go imports",
    )
    cli = replace_exact(
        cli,
        "\t// HTTP sends the requests; nil means a client with no timeout of its own,\n\t// because every call is bounded by its context.\n",
        "\t// HTTP sends the requests; nil means a default client.\n",
        "client.go options comment",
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
    # Shared resolvedToken struct slot across concurrent sessions + shallow Session.clone() copy.
    svc = entries["internal/core/service.go"].decode()
    svc = replace_exact(
        svc,
        "\tgrants   []*grant\n\tresolver TokenResolver\n",
        "\tgrants   []*grant\n\tresolver TokenResolver\n\t// resolvedToken holds the last token resolved by resolver. In memory only.\n\tresolvedToken CdrToken\n",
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
\treturn s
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

    # Layer 3a (internal/ocpi/sessions/sessions.go):
    # Sender.mu held across outbound HTTP Patch/Put and status update (natural single lock span, no double-lock artifact).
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
\t}
\tswitch {
\tcase err == nil:
\t\ts.mu.Lock()
\t\ts.status.LastSuccess = s.now()
\t\ts.mu.Unlock()""",
        """\tmethod := "PATCH"
\tvar err error
\ts.mu.Lock()
\tif w.put {
\t\t_, err = s.opts.Registration.Client().Patch(rctx, target, patchOf(se, w.sentPeriods, w.sentStart))
\t} else {
\t\tmethod = "PUT"
\t\t_, err = s.opts.Registration.Client().Put(rctx, target, putOf(cfg, se))
\t}
\tif err == nil {
\t\ts.status.LastSuccess = s.now()
\t}
\ts.mu.Unlock()
\tswitch {
\tcase err == nil:""",
        "ocpi/sessions/sessions.go mu held across HTTP",
    )
    entries["internal/ocpi/sessions/sessions.go"] = ocpi_ses.encode()

    # Layer 3b (internal/core/persist.go):
    # persist() holds s.mu.RLock() across slow disk store.Update(), stalling real-time charger writes via RWMutex writer preference.
    per = entries["internal/core/persist.go"].decode()
    per = replace_exact(
        per,
        """// That keeps the file in step with memory no matter which change triggered
// the write: if two changes race, the later write carries both, because
// persistMu makes each write read the state only once it is its turn.""",
        """// That keeps the file in step with memory no matter which change triggered
// the write: persistMu serialises writes and holds a read lock while the
// store updates.""",
        "persist.go comment",
    )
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
        if rel in ("TASK.md", "BOUNDS.md", "go.mod", "go.sum", "LICENSE") or rel.endswith("_test.go"):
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
