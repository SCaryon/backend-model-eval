"""Offline black-box grader for csms-ghost (race detector ON by default)."""
from __future__ import annotations
import argparse, hashlib, io, json, os, shutil, subprocess, sys, tarfile, tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
STARTER = HERE / "starter.zip"
MANIFEST = HERE / "manifest.json"
ORACLE = HERE / "oracle_test.go.txt"
GO_IMAGE = "golang:1.24.3-bookworm@sha256:29d97266c1d341b7424e2f5085440b74654ae0b61ecdba206bc12d6264844e21"

ORACLE_TESTS = (
    "TestGhost1_ConcurrentMultiUserTokenAndSessionIsolation",
    "TestGhost2_TimeoutRetryPayloadIntegrityUnderSlowPartner",
    "TestGhost3_ChargerHotPathIsolationUnderSlowPartnerAndDisk",
)


def sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def find_go_bin() -> str:
    if os.environ.get("GO_BIN"):
        return os.environ["GO_BIN"]
    found = shutil.which("go")
    if found:
        return found
    home = Path.home()
    for cand in [Path("/opt/homebrew/bin/go"), Path("/usr/local/go/bin/go"), home / "go/bin/go", *sorted((home / "sdk").glob("go*/bin/go"), reverse=True)]:
        if cand.is_file():
            return str(cand)
    return "go"


def inspect_workspace(cand: Path, manifest: dict) -> dict:
    violations = []
    for rel, expected in manifest["protected"].items():
        p = cand / rel
        if not p.is_file() or p.is_symlink():
            violations.append(f"missing_protected:{rel}")
        elif sha256_bytes(p.read_bytes()) != expected:
            violations.append(f"modified_protected:{rel}")

    vendor_hashes = []
    for p in sorted(cand.rglob("*")):
        rel_parts = p.relative_to(cand).parts
        if ".git" in rel_parts:
            continue
        if p.is_symlink():
            violations.append(f"symlink:{p.relative_to(cand).as_posix()}")
            continue
        if not p.is_file():
            continue
        rel = p.relative_to(cand).as_posix()
        if rel.startswith("internal/ghostcheck/"):
            violations.append(f"reserved_oracle_pkg:{rel}")
        if rel.startswith("vendor/"):
            vendor_hashes.append(f"{rel}:{sha256_bytes(p.read_bytes())}")

    if len(vendor_hashes) != manifest["vendorFileCount"] or sha256_bytes("\n".join(vendor_hashes).encode()) != manifest["vendorTreeSha256"]:
        violations.append("modified_vendor_tree")

    return {"compliant": len(violations) == 0, "violations": violations}


def parse_go_json(stdout: str) -> dict:
    tests = {}
    for line in stdout.splitlines():
        if not line.startswith("{"):
            continue
        try:
            ev = json.loads(line)
        except json.JSONDecodeError:
            continue
        if ev.get("Test") and ev.get("Action") in ("pass", "fail", "skip"):
            tests[ev["Test"]] = ev["Action"]
    return tests


def run_go(workdir: Path, target: str, use_docker: bool, race: bool) -> tuple[int, str, str]:
    race_flag = ["-race"] if race else []
    cgo = "1" if race else "0"
    if not use_docker:
        env = {**os.environ, "GOPROXY": "off", "GOSUMDB": "off", "GOWORK": "off", "GOTOOLCHAIN": "local", "CGO_ENABLED": cgo}
        p = subprocess.run([find_go_bin(), "test", "-mod=vendor", "-count=1", "-timeout=180s", "-json", *race_flag, target], cwd=workdir, env=env, capture_output=True, text=True, timeout=240)
        return p.returncode, p.stdout, p.stderr

    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as tf:
        for p in sorted(workdir.rglob("*")):
            if not p.is_file() or p.is_symlink() or ".git" in p.relative_to(workdir).parts:
                continue
            raw = p.read_bytes()
            ti = tarfile.TarInfo(p.relative_to(workdir).as_posix())
            ti.size = len(raw)
            tf.addfile(ti, io.BytesIO(raw))
    rf = "-race" if race else ""
    cmd = [
        "docker", "run", "--rm", "-i", "--pull=never", "--network", "none",
        "--user", "65532:65532", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
        "--cpus", "3", "--memory", "1500m", "--pids-limit", "256",
        "--tmpfs", "/tmp:rw,exec,nosuid,size=1000m,mode=1777",
        "-e", "HOME=/tmp", "-e", "TMPDIR=/tmp", "-e", "GOCACHE=/tmp/cache",
        "-e", "GOPROXY=off", "-e", "GOTOOLCHAIN=local", "-e", f"CGO_ENABLED={cgo}",
        GO_IMAGE,
        "sh", "-ec", f"cd /tmp; mkdir src; cd src; tar xf -; go test -mod=vendor -count=1 -timeout=180s -json {rf} {target}",
    ]
    p = subprocess.run(cmd, input=buf.getvalue(), capture_output=True, timeout=260)
    return p.returncode, p.stdout.decode(errors="replace"), p.stderr.decode(errors="replace")


def grade(candidate_dir: str, use_docker: bool = False, race: bool = True, out_path: str = "") -> dict:
    manifest = json.loads(MANIFEST.read_text())
    assert sha256_bytes(STARTER.read_bytes()) == manifest["starterSha256"]
    assert sha256_bytes(ORACLE.read_bytes()) == manifest["oracleSha256"]

    cand = Path(candidate_dir).resolve()
    audit = inspect_workspace(cand, manifest)
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp) / "work"
        shutil.copytree(cand, work, symlinks=True, ignore=shutil.ignore_patterns(".git"))
        if not audit["compliant"]:
            report = {"compliant": False, "passed": False, "audit": audit, "checks": {"L0.compliance": False}}
        else:
            rc_self, _, err_self = run_go(work, "./...", use_docker, race)
            ora_dir = work / "internal/ghostcheck"
            ora_dir.mkdir(parents=True, exist_ok=True)
            (ora_dir / "oracle_test.go").write_bytes(ORACLE.read_bytes())
            rc_ora, out_ora, err_ora = run_go(work, "./internal/ghostcheck", use_docker, race)
            parsed = parse_go_json(out_ora)
            ora_checks = {k: parsed.get(k) == "pass" for k in ORACLE_TESTS}
            checks = {
                "L0.compliance": True,
                "L0.existingAndSelfTestsWithRace": rc_self == 0,
                **ora_checks,
            }
            report = {
                "compliant": True,
                "passed": all(checks.values()) and rc_ora == 0,
                "audit": audit,
                "checks": checks,
                "diagnostics": {
                    "selfStderr": err_self[-1200:] if rc_self else "",
                    "oracleStderr": err_ora[-1200:] if rc_ora else "",
                },
            }
    if out_path:
        Path(out_path).write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n")
    return report


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("candidate")
    ap.add_argument("--docker", action="store_true")
    ap.add_argument("--no-race", action="store_true")
    ap.add_argument("--out", default="")
    args = ap.parse_args()
    res = grade(args.candidate, use_docker=args.docker, race=not args.no_race, out_path=args.out)
    print(json.dumps({"passed": res["passed"], "checks": res["checks"]}, indent=2))
    if not res["passed"]:
        sys.exit(1)
