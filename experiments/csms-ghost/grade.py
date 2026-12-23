"""Two-stage black-box grader for csms-ghost (0..3 tiered scoring):
- Stage A (race=True by default): Runs all 14 protected upstream test suites + all 3 ghostcheck concurrency tests under -race.
- Stage B (race=False, CSMS_PERF_ONLY=1): Verifies strict non-race charger hot-path P95<=25ms / P99<=50ms & 1.2s concurrent push SLOs.
"""
from __future__ import annotations
import argparse, hashlib, io, json, os, shutil, subprocess, sys, tarfile, tempfile, zipfile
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
BUILD_ARTIFACT_SUFFIXES = (".test", ".prof", ".out", ".exe")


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


def is_build_artifact(rel: str) -> bool:
    name = Path(rel).name
    return name.endswith(BUILD_ARTIFACT_SUFFIXES) or "__pycache__" in Path(rel).parts


def ignore_copy(directory: str, contents: list[str]) -> set[str]:
    ignored = {".git", "__pycache__"}
    for item in contents:
        if item.endswith(BUILD_ARTIFACT_SUFFIXES):
            ignored.add(item)
    return ignored


def inspect_workspace(cand: Path, manifest: dict) -> dict:
    violations = []
    with zipfile.ZipFile(STARTER) as zf:
        original = set(zf.namelist())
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
        if is_build_artifact(rel):
            continue
        if rel.startswith("internal/ghostcheck/"):
            violations.append(f"reserved_oracle_pkg:{rel}")
        elif rel.startswith("vendor/"):
            vendor_hashes.append(f"{rel}:{sha256_bytes(p.read_bytes())}")
        elif not rel.startswith("internal/") and rel not in manifest["protected"]:
            violations.append(f"outside_internal:{rel}")
        elif rel.startswith("internal/") and rel not in original and not rel.endswith(".go"):
            violations.append(f"unexpected_internal_file:{rel}")

    if len(vendor_hashes) != manifest["vendorFileCount"] or sha256_bytes("\n".join(vendor_hashes).encode()) != manifest["vendorTreeSha256"]:
        violations.append("modified_vendor_tree")

    return {"compliant": len(violations) == 0, "violations": violations}


def parse_go_json(stdout: str) -> tuple[dict, dict]:
    tests = {}
    outputs: dict[str, list[str]] = {}
    for line in stdout.splitlines():
        if not line.startswith("{"):
            continue
        try:
            ev = json.loads(line)
        except json.JSONDecodeError:
            continue
        tname = ev.get("Test")
        if tname:
            if ev.get("Action") == "output":
                outputs.setdefault(tname, []).append(ev.get("Output", ""))
            elif ev.get("Action") in ("pass", "fail", "skip"):
                tests[tname] = ev["Action"]
        elif ev.get("Action") == "build-output":
            outputs.setdefault("_build", []).append(ev.get("Output", ""))
    failures = {k: "".join(outputs.get(k, []))[-1500:] for k, v in tests.items() if v == "fail"}
    if "_build" in outputs:
        failures["_build"] = "".join(outputs["_build"])[-1500:]
    return tests, failures


def has_build_failure(stdout: str) -> bool:
    for line in stdout.splitlines():
        if not line.startswith("{"):
            continue
        try:
            ev = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(ev, dict) and (ev.get("Action") == "build-fail" or ev.get("FailedBuild")):
            return True
    return False


def run_build_check(workdir: Path, use_docker: bool) -> tuple[int, str, str]:
    if not use_docker:
        env = {
            **os.environ,
            "GOPROXY": "off", "GOSUMDB": "off", "GOWORK": "off", "GOTOOLCHAIN": "local",
            "CGO_ENABLED": "0",
        }
        p = subprocess.run([find_go_bin(), "build", "-mod=vendor", "-o", os.devnull, "./..."], cwd=workdir, env=env, capture_output=True, text=True, timeout=240)
        return p.returncode, p.stdout, p.stderr
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as tf:
        for p in sorted(workdir.rglob("*")):
            rel = p.relative_to(workdir).as_posix()
            if not p.is_file() or p.is_symlink() or ".git" in p.relative_to(workdir).parts or is_build_artifact(rel):
                continue
            raw = p.read_bytes()
            ti = tarfile.TarInfo(rel)
            ti.size = len(raw)
            tf.addfile(ti, io.BytesIO(raw))
    cmd = [
        "docker", "run", "--rm", "-i", "--pull=never", "--network", "none",
        "--user", "65532:65532", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
        "--cpus", "3", "--memory", "1500m", "--pids-limit", "256",
        "--tmpfs", "/tmp:rw,exec,nosuid,size=1000m,mode=1777",
        "-e", "HOME=/tmp", "-e", "TMPDIR=/tmp", "-e", "GOCACHE=/tmp/cache",
        "-e", "GOPROXY=off", "-e", "GOSUMDB=off", "-e", "GOWORK=off", "-e", "GOTOOLCHAIN=local",
        "-e", "CGO_ENABLED=0",
        GO_IMAGE,
        "sh", "-ec", "cd /tmp; mkdir src; cd src; tar xf -; go build -mod=vendor -o /dev/null ./...",
    ]
    p = subprocess.run(cmd, input=buf.getvalue(), capture_output=True, timeout=260)
    return p.returncode, p.stdout.decode(errors="replace"), p.stderr.decode(errors="replace")


def run_go(workdir: Path, target: str, use_docker: bool, race: bool, perf_only: bool = False) -> tuple[int, str, str]:
    race_flag = ["-race"] if race else []
    cgo = "1" if race else "0"
    perf_env = "1" if perf_only else "0"
    run_filter = ["-run", "^TestGhost3_ChargerHotPathIsolationUnderSlowPartnerAndDisk$"] if perf_only else []
    if not use_docker:
        env = {
            **os.environ,
            "GOPROXY": "off", "GOSUMDB": "off", "GOWORK": "off", "GOTOOLCHAIN": "local",
            "CGO_ENABLED": cgo, "CSMS_PERF_ONLY": perf_env,
        }
        p = subprocess.run([find_go_bin(), "test", "-mod=vendor", "-count=1", "-timeout=180s", "-json", *race_flag, *run_filter, target], cwd=workdir, env=env, capture_output=True, text=True, timeout=240)
        return p.returncode, p.stdout, p.stderr

    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as tf:
        for p in sorted(workdir.rglob("*")):
            rel = p.relative_to(workdir).as_posix()
            if not p.is_file() or p.is_symlink() or ".git" in p.relative_to(workdir).parts or is_build_artifact(rel):
                continue
            raw = p.read_bytes()
            ti = tarfile.TarInfo(rel)
            ti.size = len(raw)
            tf.addfile(ti, io.BytesIO(raw))
    rf = "-race" if race else ""
    rflt = "-run '^TestGhost3_ChargerHotPathIsolationUnderSlowPartnerAndDisk$'" if perf_only else ""
    cmd = [
        "docker", "run", "--rm", "-i", "--pull=never", "--network", "none",
        "--user", "65532:65532", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
        "--cpus", "3", "--memory", "1500m", "--pids-limit", "256",
        "--tmpfs", "/tmp:rw,exec,nosuid,size=1000m,mode=1777",
        "-e", "HOME=/tmp", "-e", "TMPDIR=/tmp", "-e", "GOCACHE=/tmp/cache",
        "-e", "GOPROXY=off", "-e", "GOSUMDB=off", "-e", "GOWORK=off", "-e", "GOTOOLCHAIN=local",
        "-e", f"CGO_ENABLED={cgo}", "-e", f"CSMS_PERF_ONLY={perf_env}",
        GO_IMAGE,
        "sh", "-ec", f"cd /tmp; mkdir src; cd src; tar xf -; go test -mod=vendor -count=1 -timeout=180s -json {rf} {rflt} {target}",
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
        shutil.copytree(cand, work, symlinks=True, ignore=ignore_copy)
        if not audit["compliant"]:
            report = {"compliant": False, "passed": False, "level": 0, "audit": audit, "checks": {"L0.compliance": False}}
        else:
            rc_build, out_build, err_build = run_build_check(work, use_docker)
            rc_self, out_self, err_self = run_go(work, "./...", use_docker, race, perf_only=False)
            _, self_failures = parse_go_json(out_self)
            ora_dir = work / "internal/ghostcheck"
            ora_dir.mkdir(parents=True, exist_ok=True)
            (ora_dir / "oracle_test.go").write_bytes(ORACLE.read_bytes())

            # Stage A: Concurrency & attribution tests WITH -race
            rc_ora, out_ora, err_ora = run_go(work, "./internal/ghostcheck", use_docker, race, perf_only=False)
            parsed_a, ora_failures = parse_go_json(out_ora)

            # Stage B: Clean non-race wall-clock SLO pass for TestGhost3
            rc_perf, out_perf, err_perf = run_go(work, "./internal/ghostcheck", use_docker, False, perf_only=True)
            parsed_b, perf_failures = parse_go_json(out_perf)
            ora_failures.update(perf_failures)

            g1_ok = parsed_a.get(ORACLE_TESTS[0]) == "pass"
            g2_ok = parsed_a.get(ORACLE_TESTS[1]) == "pass"
            g3_ok = (parsed_a.get(ORACLE_TESTS[2]) == "pass") and (rc_perf == 0) and (parsed_b.get(ORACLE_TESTS[2]) == "pass")

            compile_ok = (
                (rc_build == 0)
                and (not has_build_failure(out_self))
                and (not has_build_failure(out_ora))
                and (not has_build_failure(out_perf))
            )
            base_ok = compile_ok and (rc_self == 0)
            lvl = int(g1_ok) + int(g2_ok) + int(g3_ok) if base_ok else 0
            checks = {
                "L0.compliance": True,
                "L0.compile": compile_ok,
                "L0.existingAndSelfTestsWithRace": rc_self == 0,
                ORACLE_TESTS[0]: g1_ok,
                ORACLE_TESTS[1]: g2_ok,
                ORACLE_TESTS[2]: g3_ok,
            }
            report = {
                "compliant": True,
                "passed": base_ok and lvl == 3 and rc_ora == 0 and rc_perf == 0,
                "level": lvl,
                "audit": audit,
                "checks": checks,
                "diagnostics": {
                    "buildStderr": (err_build or out_build)[-1200:] if rc_build else "",
                    "selfStderr": err_self[-1200:] if rc_self else "",
                    "selfFailures": self_failures,
                    "oracleStderr": (err_ora + "\n" + err_perf).strip()[-1200:] if (rc_ora or rc_perf) else "",
                    "oracleFailures": ora_failures,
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
    print(json.dumps({"level": res["level"], "passed": res["passed"], "checks": res["checks"]}, indent=2))
    if not res["passed"]:
        sys.exit(1)
