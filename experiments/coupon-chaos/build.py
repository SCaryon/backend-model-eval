"""Assemble starter.zip from vendored Go dependencies and compile isolated Go binaries."""
import hashlib, io, os, shutil, subprocess, sys, tarfile, tempfile, zipfile
from pathlib import Path
from run import PHASES, here, images, trial, work
sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"bench"))
import go_checks as go

starter = here / "starter.zip"
# Reuse only the frozen Go modules and vendor tree, including in standalone exports.
vendor_donor = starter


def _gofmt_bytes(raw: bytes) -> bytes:
    gofmt = shutil.which("gofmt") or "gofmt"
    p = subprocess.run([gofmt], input=raw, capture_output=True, check=True)
    return p.stdout


def prepare():
    assert vendor_donor.is_file(), f"missing vendored base archive: {vendor_donor}"
    entries = {}
    with zipfile.ZipFile(vendor_donor) as z:
        for n in z.namelist():
            if n in ("go.mod", "go.sum") or (n.startswith("vendor/") and not n.endswith("/")):
                raw = z.read(n)
                if n.startswith("vendor/") and n.endswith(".go"):
                    raw = _gofmt_bytes(raw)
                entries[n] = raw
    for doc in ("TASK.md", "PRD.md", "BOUNDS.md"):
        entries[doc] = (here / doc).read_bytes()
    # Finish reading the dependency archive before replacing it.
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED) as z:
        for n in sorted(entries):
            info = zipfile.ZipInfo(n, (2026, 1, 1, 0, 0, 0))
            info.external_attr = 0o644 << 16
            z.writestr(info, entries[n], compress_type=zipfile.ZIP_DEFLATED)
    starter.write_bytes(output.getvalue())
    digest = hashlib.sha256(output.getvalue()).hexdigest()
    print("starter.zip entries:", len(entries), "sha256:", digest)
    return digest


def check_local_compile(go_bin="go"):
    """Verify reference.go.txt compiles cleanly offline against starter.zip vendor without Docker."""
    with tempfile.TemporaryDirectory() as d:
        d = Path(d)
        with zipfile.ZipFile(starter) as z:
            z.extractall(d)
        (d / "cmd/server").mkdir(parents=True, exist_ok=True)
        (d / "cmd/server/main.go").write_bytes((here / "reference.go.txt").read_bytes())
        env = {**os.environ, "CGO_ENABLED": "0", "GOPROXY": "off", "GOSUMDB": "off", "GOWORK": "off", "GOTOOLCHAIN": "local"}
        subprocess.run([go_bin, "build", "-mod=vendor", "-trimpath", "-o", str(d / "server"), "./cmd/server"], cwd=d, env=env, check=True, timeout=120)
        print("local offline compile OK:", (d / "server").stat().st_size, "bytes")


def build(candidate=None):
    with zipfile.ZipFile(starter) as z:
        files = {n: z.read(n) for n in z.namelist()}
    out = work
    if candidate is None:
        files["cmd/server/main.go"] = (here / "reference.go.txt").read_bytes()
    else:
        candidate = Path(candidate).resolve()
        for n, b in files.items():
            if not (candidate/n).is_file() or (candidate / n).read_bytes() != b:
                raise ValueError("protected file changed: " + n)
        for p in candidate.rglob("*"):
            if p.is_symlink():
                raise ValueError("symlink")
            if not p.is_file():
                continue
            n = str(p.relative_to(candidate))
            if n in files or ".git" in p.relative_to(candidate).parts:
                continue
            if n.startswith("vendor/") or p.name in ("go.mod", "go.work", "go.sum"):
                raise ValueError(n)
            files[n] = p.read_bytes()
        out = Path(tempfile.mkdtemp(prefix="coupon-answers-", dir=work))
    with tempfile.TemporaryDirectory(prefix="coupon-src-") as tmp:
        root = Path(tmp)
        for name, data in files.items():
            if Path(name).is_absolute() or ".." in Path(name).parts:
                raise ValueError(name)
            (root/name).parent.mkdir(parents=True,exist_ok=True)
            (root/name).write_bytes(data)
        return go.build_binary(root, "./cmd/server", out / "server")


if __name__ == "__main__":
    work.mkdir(parents=True, exist_ok=True)
    if sys.argv[1:] == ["prepare"]:
        prepare()
    elif sys.argv[1] == "check-compile":
        check_local_compile(sys.argv[2] if len(sys.argv) > 2 else "go")
    elif sys.argv[1:] == ["reference"]:
        build()
    elif len(sys.argv) == 3 and sys.argv[1] == "grade":
        binary = build(sys.argv[2])
        passed = True
        for phase in PHASES:
            res = trial("candidate", phase, binary)
            passed &= all(res["checks"].values())
        if not passed:
            raise SystemExit(1)
    else:
        raise SystemExit("prepare | check-compile [GO_BIN] | reference | grade CANDIDATE")
