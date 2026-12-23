"""Assemble the clean 24k-line headless-csms starter.zip (87 business Go files + 14 protected legacy tests)."""
import hashlib, json, os, shutil, subprocess, tempfile, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
L_DONOR = ROOT / "output/仓库定位排查/starters/L.zip"
REPAIR_DIFF = ROOT / "output/仓库定位排查/repair.diff"
CHARGE_DONOR = ROOT / "output/跨项目选题/starters/charge.zip"
STARTER = HERE / "starter.zip"
MANIFEST = HERE / "manifest.json"


def sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def find_gofmt_bin() -> str:
    go_bin = os.environ.get("GO_BIN")
    if go_bin:
        cand = Path(go_bin).with_name("gofmt")
        if cand.is_file():
            return str(cand)
    found = shutil.which("gofmt")
    if found:
        return found
    home = Path.home()
    for cand in [Path("/opt/homebrew/bin/gofmt"), Path("/usr/local/go/bin/gofmt"), home / "go/bin/gofmt", *sorted((home / "sdk").glob("go*/bin/gofmt"), reverse=True)]:
        if cand.is_file():
            return str(cand)
    return "gofmt"


def assemble() -> dict:
    assert L_DONOR.is_file(), f"missing {L_DONOR}"
    assert REPAIR_DIFF.is_file(), f"missing {REPAIR_DIFF}"
    assert CHARGE_DONOR.is_file(), f"missing {CHARGE_DONOR}"

    with tempfile.TemporaryDirectory() as d:
        dpath = Path(d)
        with zipfile.ZipFile(L_DONOR) as zl, zipfile.ZipFile(CHARGE_DONOR) as zc:
            zl.extractall(dpath)
            for name in ("tickets.json", "TASK.md", "README.md"):
                p = dpath / name
                if p.exists():
                    p.unlink()
            shutil.rmtree(dpath / "cmd", ignore_errors=True)

            # Revert the 3 synthetic repo-triage faults to restore clean upstream code
            subprocess.run(["git", "apply", str(REPAIR_DIFF)], cwd=dpath, check=True)

            # Overlay upstream unit tests and test helpers (clocktest, statetest) from charge.zip
            for n in zc.namelist():
                if n.startswith("vendor/") or n in ("TASK.md", "README.md", "docs/对账.md", "go.mod", "go.sum") or n.endswith("/"):
                    continue
                dest = dpath / n
                if not dest.is_file():
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_bytes(zc.read(n))

            # Merge offline vendor (yaml.v3, uuid, gorilla/websocket)
            ws_entries = {n: zl.read(n) for n in zl.namelist() if n.startswith("vendor/github.com/gorilla/websocket/")}
            for n in zc.namelist():
                if n.startswith("vendor/") and not n.endswith("/"):
                    dest = dpath / n
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_bytes(zc.read(n))
            for n, b in ws_entries.items():
                dest = dpath / n
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(b)

            gm = zc.read("go.mod").decode()
            if "gorilla/websocket" not in gm:
                gm += "\nrequire github.com/gorilla/websocket v1.4.2\n"
            (dpath / "go.mod").write_text(gm)
            (dpath / "go.sum").write_bytes(zc.read("go.sum"))

            mt = zc.read("vendor/modules.txt").decode()
            if "gorilla/websocket" not in mt:
                mt += "# github.com/gorilla/websocket v1.4.2\n## explicit; go 1.12\ngithub.com/gorilla/websocket\n"
            (dpath / "vendor/modules.txt").write_text(mt)

        # Normalize vendor Go formatting so running `gofmt -w .` never mutates protected vendor files.
        subprocess.run([find_gofmt_bin(), "-w", "vendor"], cwd=dpath, check=True)

        # Inject csms-parking TASK.md & BOUNDS.md
        (dpath / "TASK.md").write_bytes((HERE / "TASK.md").read_bytes())
        (dpath / "BOUNDS.md").write_bytes((HERE / "BOUNDS.md").read_bytes())

        entries = {}
        protected = {}
        go_biz_files, go_biz_lines, go_test_files, go_test_lines = 0, 0, 0, 0
        biz_pkgs = set()

        for p in sorted(dpath.rglob("*")):
            if not p.is_file():
                continue
            rel = p.relative_to(dpath).as_posix()
            raw = p.read_bytes()
            entries[rel] = raw
            if rel in ("TASK.md", "BOUNDS.md", "LICENSE", "go.mod", "go.sum") or rel.startswith("vendor/") or rel.endswith("_test.go"):
                protected[rel] = sha256_bytes(raw)
            if not rel.startswith("vendor/") and rel.endswith(".go"):
                ln = raw.count(b"\n")
                if rel.endswith("_test.go"):
                    go_test_files += 1
                    go_test_lines += ln
                else:
                    go_biz_files += 1
                    go_biz_lines += ln
                    biz_pkgs.add(os.path.dirname(rel))

        with zipfile.ZipFile(STARTER, "w", compression=zipfile.ZIP_DEFLATED) as zout:
            for rel, raw in sorted(entries.items()):
                zi = zipfile.ZipInfo(rel, (2026, 1, 1, 0, 0, 0))
                zi.external_attr = 0o644 << 16
                zout.writestr(zi, raw, compress_type=zipfile.ZIP_DEFLATED)

        starter_sha = sha256_bytes(STARTER.read_bytes())
        meta = {
            "issue": 7,
            "key": "csms-parking",
            "starterSha256": starter_sha,
            "oracleSha256": sha256_bytes((HERE / "oracle_test.go.txt").read_bytes()),
            "stats": {
                "totalEntries": len(entries),
                "businessGoFiles": go_biz_files,
                "businessGoLines": go_biz_lines,
                "businessPackages": len(biz_pkgs),
                "protectedLegacyTestFiles": go_test_files,
                "protectedLegacyTestLines": go_test_lines,
            },
            "protected": protected,
        }
        MANIFEST.write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
        print("Assembled starter.zip:", starter_sha, meta["stats"])
        return meta


if __name__ == "__main__":
    assemble()
