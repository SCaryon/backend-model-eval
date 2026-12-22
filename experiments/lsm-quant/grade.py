"""Two-stage black-box grader for lsm-quant:
Stage A: Correctness, LWW zombie protection, concurrency & torn-write crash recovery WITH -race.
Stage B: 64MiB memory-capped (>84MiB uncompressible dataset) tiered throughput & P99 benchmark WITHOUT -race overhead.
"""
from __future__ import annotations
import argparse, hashlib, io, json, os, re, shutil, subprocess, sys, tarfile, tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
STARTER = HERE / "starter.zip"
MANIFEST = HERE / "manifest.json"
ORACLE = HERE / "oracle_test.go.txt"
GO_IMAGE = "golang:1.24.3-bookworm@sha256:29d97266c1d341b7424e2f5085440b74254ae0b61ecdba206bc12d6264844e21"
# Keep exact digest aligned with repository standard:
GO_IMAGE = "golang:1.24.3-bookworm@sha256:29d97266c1d341b7424e2f5085440b74654ae0b61ecdba206bc12d6264844e21"

L0_TESTS = (
    "TestL0_LWWZombieResurrectionAndRangeSemantics",
    "TestL0_ConcurrentReadWriteAndTornWriteCrashRecovery",
)
BENCH_TEST = "TestL1ToL4_MemoryCappedTieredBenchmark"
TIER_NAMES = {0: "unqualified", 1: "bronze", 2: "silver", 3: "gold", 4: "challenger"}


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
        if rel.startswith("internal/lsmcheck/"):
            violations.append(f"reserved_oracle_pkg:{rel}")
        if rel.endswith(".go") and not rel.endswith("_test.go"):
            src = p.read_text(errors="ignore")
            for banned in ('"os/exec"', '"net"', '"net/http"', "SetMemoryLimit", "SetGCPercent"):
                if banned in src:
                    violations.append(f"banned_construct:{rel}:{banned}")
    return {"compliant": len(violations) == 0, "violations": violations}


def parse_go_json(stdout: str) -> tuple[dict, dict | None]:
    tests = {}
    bench = None
    for line in stdout.splitlines():
        if not line.startswith("{"):
            continue
        try:
            ev = json.loads(line)
        except json.JSONDecodeError:
            continue
        if ev.get("Test") and ev.get("Action") in ("pass", "fail", "skip"):
            tests[ev["Test"]] = ev["Action"]
        out_txt = ev.get("Output", "")
        if "BENCH_RESULT " in out_txt:
            m = re.search(r"BENCH_RESULT\s+(\{.*\})", out_txt)
            if m:
                try:
                    bench = json.loads(m.group(1))
                except json.JSONDecodeError:
                    pass
    return tests, bench


def pack_tar(workdir: Path) -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as tf:
        for p in sorted(workdir.rglob("*")):
            if not p.is_file() or p.is_symlink() or ".git" in p.relative_to(workdir).parts:
                continue
            raw = p.read_bytes()
            ti = tarfile.TarInfo(p.relative_to(workdir).as_posix())
            ti.size = len(raw)
            tf.addfile(ti, io.BytesIO(raw))
    return buf.getvalue()


def run_stage_a(workdir: Path, target: str, use_docker: bool, race: bool) -> tuple[int, str, str]:
    race_flag = ["-race"] if race else []
    cgo = "1" if race else "0"
    if not use_docker:
        env = {**os.environ, "GOPROXY": "off", "GOSUMDB": "off", "GOWORK": "off", "GOTOOLCHAIN": "local", "CGO_ENABLED": cgo}
        env.pop("LSM_BENCH_RUN", None)
        p = subprocess.run([find_go_bin(), "test", "-count=1", "-timeout=120s", "-json", *race_flag, target], cwd=workdir, env=env, capture_output=True, text=True, timeout=180)
        return p.returncode, p.stdout, p.stderr
    rf = "-race" if race else ""
    cmd = [
        "docker", "run", "--rm", "-i", "--pull=never", "--network", "none",
        "--user", "65532:65532", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
        "--cpus", "2", "--memory", "1024m", "--pids-limit", "256",
        "--tmpfs", "/tmp:rw,exec,nosuid,size=768m,mode=1777",
        "-e", "HOME=/tmp", "-e", "TMPDIR=/tmp", "-e", "GOCACHE=/tmp/cache",
        "-e", "GOPROXY=off", "-e", "GOTOOLCHAIN=local", "-e", f"CGO_ENABLED={cgo}",
        GO_IMAGE,
        "sh", "-ec", f"cd /tmp; mkdir src; cd src; tar xf -; go test -count=1 -timeout=120s -json {rf} {target}",
    ]
    p = subprocess.run(cmd, input=pack_tar(workdir), capture_output=True, timeout=200)
    return p.returncode, p.stdout.decode(errors="replace"), p.stderr.decode(errors="replace")


def run_stage_b_bench(workdir: Path, use_docker: bool) -> tuple[int, str, str]:
    """Compile benchmark binary first, then execute under strict 1-CPU / 64MiB memory cap without -race."""
    if not use_docker:
        bin_path = workdir / "lsmcheck_bench.test"
        env = {**os.environ, "GOPROXY": "off", "GOSUMDB": "off", "GOWORK": "off", "GOTOOLCHAIN": "local", "CGO_ENABLED": "0", "GOMAXPROCS": "1", "LSM_BENCH_RUN": "1"}
        cb = subprocess.run([find_go_bin(), "test", "-c", "-o", str(bin_path), "./internal/lsmcheck"], cwd=workdir, env=env, capture_output=True, text=True, timeout=120)
        if cb.returncode != 0:
            return cb.returncode, cb.stdout, cb.stderr
        p = subprocess.run([find_go_bin(), "tool", "test2json", "-t", str(bin_path), "-test.v", "-test.count=1", "-test.timeout=120s", "-test.run", f"^{BENCH_TEST}$"], cwd=workdir, env=env, capture_output=True, text=True, timeout=150)
        return p.returncode, p.stdout, p.stderr
    # In Docker mode: compile in builder container, then execute compiled test binary inside strict 64MiB RAM + 1 CPU container!
    build_cmd = [
        "docker", "run", "--rm", "-i", "--pull=never", "--network", "none",
        "--user", "65532:65532", "--read-only", "--cap-drop", "ALL",
        "--tmpfs", "/tmp:rw,exec,nosuid,size=512m,mode=1777",
        "-e", "HOME=/tmp", "-e", "TMPDIR=/tmp", "-e", "GOCACHE=/tmp/cache",
        "-e", "GOPROXY=off", "-e", "GOTOOLCHAIN=local", "-e", "CGO_ENABLED=0",
        GO_IMAGE,
        "sh", "-ec", "cd /tmp; mkdir src; cd src; tar xf -; go test -c -o /tmp/bench.test ./internal/lsmcheck >&2; cat /tmp/bench.test",
    ]
    bproc = subprocess.run(build_cmd, input=pack_tar(workdir), capture_output=True, timeout=150)
    if bproc.returncode != 0:
        return bproc.returncode, "", bproc.stderr.decode(errors="replace")
    # Note: disk tmpfs would count against --memory=64m if mounted as tmpfs, so mount a temporary host dir for /workdisk while capping container RAM+swap at 64m!
    with tempfile.TemporaryDirectory() as host_disk:
        os.chmod(host_disk, 0o777)
        bin_file = Path(host_disk) / "bench.test"
        bin_file.write_bytes(bproc.stdout)
        os.chmod(bin_file, 0o755)
        run_cmd = [
            "docker", "run", "--rm", "--pull=never", "--network", "none",
            "--user", "65532:65532", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
            "--cpus", "1", "--memory", "64m", "--memory-swap", "64m", "--pids-limit", "64",
            "-v", f"{host_disk}:/workdisk:rw",
            "-e", "HOME=/workdisk", "-e", "TMPDIR=/workdisk", "-e", "GOMAXPROCS=1", "-e", "LSM_BENCH_RUN=1",
            GO_IMAGE,
            "/workdisk/bench.test", "-test.v", "-test.count=1", "-test.timeout=120s", "-test.run", f"^{BENCH_TEST}$",
        ]
        rproc = subprocess.run(run_cmd, capture_output=True, text=True, timeout=150)
        # Convert raw -test.v output lines so parse_go_json can read BENCH_RESULT
        fake_json = []
        for ln in rproc.stdout.splitlines():
            fake_json.append(json.dumps({"Test": BENCH_TEST, "Action": "output", "Output": ln + "\n"}))
        fake_json.append(json.dumps({"Test": BENCH_TEST, "Action": "pass" if rproc.returncode == 0 else "fail"}))
        return rproc.returncode, "\n".join(fake_json), rproc.stderr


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
            report = {"compliant": False, "passed": False, "tier": 0, "tierName": TIER_NAMES[0], "audit": audit, "checks": {"L0.compliance": False}, "benchmark": None}
        else:
            rc_self, _, err_self = run_stage_a(work, "./...", use_docker, race)
            ora_dir = work / "internal/lsmcheck"
            ora_dir.mkdir(parents=True, exist_ok=True)
            (ora_dir / "oracle_test.go").write_bytes(ORACLE.read_bytes())
            rc_l0, out_l0, err_l0 = run_stage_a(work, "./internal/lsmcheck", use_docker, race)
            parsed_l0, _ = parse_go_json(out_l0)
            l0_checks = {k: parsed_l0.get(k) == "pass" for k in L0_TESTS}
            l0_ok = (rc_self == 0) and (rc_l0 == 0) and all(l0_checks.values())

            bench_data = None
            tier = 0
            bench_passed = False
            err_bench = ""
            if l0_ok:
                rc_b, out_b, err_bench = run_stage_b_bench(work, use_docker)
                parsed_b, bench_data = parse_go_json(out_b)
                bench_passed = (rc_b == 0) and (parsed_b.get(BENCH_TEST) == "pass") and (bench_data is not None) and bool(bench_data.get("memoryOk"))
                if bench_passed:
                    tier = int(bench_data.get("tier", 1))

            checks = {
                "L0.compliance": True,
                "L0.selfAndRaceTests": rc_self == 0,
                **l0_checks,
                "L1.memoryCapped64MiBSurvival": bench_passed and tier >= 1,
                "L2.silver_12kOps_2msP99": bench_passed and tier >= 2,
                "L3.gold_45kOps_400usP99": bench_passed and tier >= 3,
                "L4.challenger_110kOps_120usP99": bench_passed and tier >= 4,
            }
            report = {
                "compliant": True,
                "passed": l0_ok and tier >= 1,
                "tier": tier,
                "tierName": TIER_NAMES[tier],
                "audit": audit,
                "checks": checks,
                "benchmark": bench_data,
                "diagnostics": {
                    "selfStderr": err_self[-1000:] if rc_self else "",
                    "l0Stderr": err_l0[-1000:] if rc_l0 else "",
                    "benchStderr": err_bench[-1000:] if err_bench else "",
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
    print(json.dumps({"tier": res["tier"], "tierName": res["tierName"], "passed": res["passed"], "benchmark": res["benchmark"], "checks": res["checks"]}, indent=2))
    if not res["passed"]:
        sys.exit(1)
