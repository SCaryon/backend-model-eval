"""Assemble starter.zip from vendored Go dependencies and compile isolated Go binaries."""
import hashlib, io, os, shutil, subprocess, sys, tarfile, tempfile, zipfile
from pathlib import Path
from run import PHASES, here, images, trial, work

starter = here / "starter.zip"
vendor_donor = here.parent / "takeout-v2/starter.zip"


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
    with zipfile.ZipFile(starter, "w", compression=zipfile.ZIP_DEFLATED) as z:
        for n in sorted(entries):
            info = zipfile.ZipInfo(n, (2026, 1, 1, 0, 0, 0))
            info.external_attr = 0o644 << 16
            z.writestr(info, entries[n], compress_type=zipfile.ZIP_DEFLATED)
    digest = hashlib.sha256(starter.read_bytes()).hexdigest()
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
            if (candidate / n).read_bytes() != b:
                raise ValueError("protected file changed: " + n)
        for p in candidate.rglob("*"):
            if p.is_symlink():
                raise ValueError("symlink")
            if not p.is_file():
                continue
            n = str(p.relative_to(candidate))
            if n in files or ".git" in p.parts:
                continue
            if n.startswith("vendor/") or p.name in ("go.mod", "go.work", "go.sum"):
                raise ValueError(n)
            if p.suffix in (".go", ".json", ".sql", ".txt", ".md", ".yaml", ".html") or "testdata" in p.parts:
                files[n] = p.read_bytes()
        out = Path(tempfile.mkdtemp(prefix="coupon-answers-", dir=work))
    data = io.BytesIO()
    with tarfile.open(fileobj=data, mode="w") as archive:
        for n, b in files.items():
            if n.startswith("/") or ".." in Path(n).parts:
                raise ValueError(n)
            f = tarfile.TarInfo(n)
            f.size = len(b)
            archive.addfile(f, io.BytesIO(b))
    r = subprocess.run(
        [
            "docker", "run", "--rm", "--pull=never", "-i", "--network", "none",
            "--user", "65532", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
            "--read-only", "--cpus", "3", "--memory", "1500m", "--pids-limit", "150",
            "--tmpfs", "/tmp:rw,exec,nosuid,size=1000m,mode=1777",
            "-e", "HOME=/tmp", "-e", "GOCACHE=/tmp/cache", "-e", "GOPROXY=off",
            "-e", "CGO_ENABLED=0", "-e", "GOTOOLCHAIN=local", "-e", "GOMAXPROCS=3",
            images["go"],
            "sh", "-ec",
            "cd /tmp; mkdir build; cd build; tar xf -; go build -buildvcs=false -mod=vendor -trimpath ./... && go build -buildvcs=false -mod=vendor -trimpath -o /tmp/server ./cmd/server; cat /tmp/server",
        ],
        input=data.getvalue(),
        stdout=subprocess.PIPE,
        check=True,
        timeout=300,
    )
    if not r.stdout.startswith(b"\x7fELF"):
        raise ValueError("missing ELF binary")
    binary = out / "server"
    binary.write_bytes(r.stdout)
    print("built", binary, hashlib.sha256(r.stdout).hexdigest(), flush=True)
    return binary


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
