"""Offline black-box grader for csms-parking (supports air-gapped Docker and local Go toolchains)."""
import argparse, hashlib, io, json, os, shutil, subprocess, sys, tarfile, tempfile, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
STARTER = HERE / "starter.zip"
MANIFEST = HERE / "manifest.json"
ORACLE = HERE / "oracle_test.go.txt"
GO_IMAGE = "golang:1.24.3-bookworm@sha256:29d97266c1d341b7424e2f5085440b74654ae0b61ecdba206bc12d6264844e21"
ORACLE_TESTS = (
    "TestL1_YAMLConfigValidation",
    "TestL1_GracePeriodMultiPauseAndExactVAT",
    "TestL1_WithinGraceNoParkingCharge",
    "TestL2_LiveTariffHotUpdateInFlightIsolationAndCredit",
    "TestL2_CrashRestartAndLegacyStateBackwardCompat",
    "TestL2_OfflineBackfillHistoricalTimestamps",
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


BUILD_ARTIFACT_SUFFIXES = (".test", ".prof", ".out", ".exe")


def ignored_artifacts(directory, names):
    return [n for n in names if n == ".git" or
            (n.endswith(BUILD_ARTIFACT_SUFFIXES) and (Path(directory) / n).is_file())]


def inspect_workspace(candidate: Path, manifest: dict) -> dict:
    protected = manifest["protected"]
    violations = []
    with zipfile.ZipFile(STARTER) as zf:
        starter_files = {n: sha256_bytes(zf.read(n)) for n in zf.namelist() if not n.endswith("/")}

    for rel, expected_sha in protected.items():
        p = candidate / rel
        if not p.is_file() or p.is_symlink():
            violations.append(f"missing_protected:{rel}")
        elif sha256_bytes(p.read_bytes()) != expected_sha:
            violations.append(f"modified_protected:{rel}")

    for rel in starter_files:
        if rel not in protected and (rel.startswith('vendor/') or not rel.startswith('internal/')) and not (candidate / rel).is_file():
            violations.append(f"missing_protected:{rel}")

    changed_biz_files = []
    added_test_files = []
    changed_pkgs = set()
    for p in sorted(candidate.rglob("*")):
        if ".git" in p.relative_to(candidate).parts:
            continue
        if p.is_symlink():
            violations.append(f"symlink:{p.relative_to(candidate).as_posix()}")
            continue
        if not p.is_file():
            continue
        rel = p.relative_to(candidate).as_posix()
        if rel.startswith("internal/parkingcheck/"):
            violations.append(f"reserved_oracle_pkg:{rel}")
            continue
        cur_sha = sha256_bytes(p.read_bytes())
        if rel.startswith("vendor/") and starter_files.get(rel) != cur_sha:
            violations.append(f"unexpected_vendor_file:{rel}")
            continue
        if rel not in starter_files and rel.endswith(BUILD_ARTIFACT_SUFFIXES):
            continue
        if not rel.startswith(("internal/", "vendor/")) and starter_files.get(rel) != cur_sha and not (rel.endswith("_test.go") and rel not in starter_files):
            violations.append(f"outside_internal:{rel}")
        if rel.endswith(".go") and not rel.startswith("vendor/"):
            if rel.endswith("_test.go"):
                if rel not in starter_files:
                    added_test_files.append(rel)
            else:
                if starter_files.get(rel) != cur_sha:
                    changed_biz_files.append(rel)
                    changed_pkgs.add(os.path.dirname(rel))

    return {
        "compliant": len(violations) == 0,
        "violations": violations,
        "changedBusinessFiles": changed_biz_files,
        "changedBusinessPackages": sorted(changed_pkgs),
        "addedTestFiles": added_test_files,
    }


def parse_go_test_json(stdout: str) -> dict:
    tests = {}
    pkgs = {}
    output = {}
    build_failed = []
    for line in stdout.splitlines():
        if not line.startswith("{"):
            continue
        try:
            ev = json.loads(line)
        except json.JSONDecodeError:
            continue
        act = ev.get("Action")
        pkg = ev.get("Package", "")
        tst = ev.get("Test")
        if act == "build-fail" or ev.get("FailedBuild"):
            target = ev.get("ImportPath") or ev.get("FailedBuild") or pkg or "?"
            if target not in build_failed:
                build_failed.append(target)
        parent = (tst or "").split("/", 1)[0]
        if parent in ORACLE_TESTS and act == "output":
            output[parent] = (output.get(parent, "") + ev.get("Output", ""))[-3000:]
        elif tst and act in ("pass", "fail", "skip"):
            tests[tst] = act
        elif (not tst) and pkg and act in ("pass", "fail"):
            pkgs[pkg] = act
    return {"tests": tests, "packages": pkgs, "buildFailed": build_failed,
            "failures": {t: value.strip() for t, value in output.items() if tests.get(t) == "fail"}}


def run_go_build_local(workdir: Path) -> tuple[int, str, str]:
    go_bin = find_go_bin()
    env = {
        **os.environ,
        "GOPROXY": "off",
        "GOSUMDB": "off",
        "GOWORK": "off",
        "GOTOOLCHAIN": "local",
        "CGO_ENABLED": "0",
    }
    p = subprocess.run([go_bin, "build", "-mod=vendor", "-o", os.devnull, "./..."], cwd=workdir, env=env, capture_output=True, text=True, timeout=240)
    return p.returncode, p.stdout, p.stderr


def run_go_build_docker(workdir: Path) -> tuple[int, str, str]:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as tf:
        for p in sorted(workdir.rglob("*")):
            if not p.is_file() or p.is_symlink() or ".git" in p.relative_to(workdir).parts:
                continue
            rel = p.relative_to(workdir).as_posix()
            raw = p.read_bytes()
            ti = tarfile.TarInfo(rel)
            ti.size = len(raw)
            tf.addfile(ti, io.BytesIO(raw))
    cmd = [
        "docker", "run", "--rm", "-i", "--pull=never", "--network", "none",
        "--user", "65532:65532", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
        "--cpus", "3", "--memory", "1600m", "--pids-limit", "180",
        "--tmpfs", "/tmp:rw,exec,nosuid,size=1100m,mode=1777",
        "-e", "HOME=/tmp", "-e", "TMPDIR=/tmp", "-e", "GOCACHE=/tmp/cache",
        "-e", "GOPROXY=off", "-e", "GOSUMDB=off", "-e", "GOWORK=off",
        "-e", "GOTOOLCHAIN=local", "-e", "CGO_ENABLED=0",
        GO_IMAGE,
        "sh", "-ec",
        "cd /tmp; mkdir src; cd src; tar xf -; go build -mod=vendor -o /dev/null ./...",
    ]
    p = subprocess.run(cmd, input=buf.getvalue(), capture_output=True, timeout=300)
    return p.returncode, p.stdout.decode(errors="replace"), p.stderr.decode(errors="replace")


def run_go_tests_local(workdir: Path, target: str, race: bool = False, *, run: str = "") -> tuple[int, str, str]:
    go_bin = find_go_bin()
    env = {
        **os.environ,
        "GOPROXY": "off",
        "GOSUMDB": "off",
        "GOWORK": "off",
        "GOTOOLCHAIN": "local",
        "CGO_ENABLED": "1" if race else "0",
    }
    cmd = [go_bin, "test", "-mod=vendor", "-count=1", "-timeout=90s", "-json"]
    if race:
        cmd.append("-race")
    if run:
        cmd.extend(["-run", run])
    cmd.append(target)
    p = subprocess.run(cmd, cwd=workdir, env=env, capture_output=True, text=True, timeout=240)
    return p.returncode, p.stdout, p.stderr


def run_go_tests_docker(workdir: Path, target: str, race: bool = False) -> tuple[int, str, str]:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as tf:
        for p in sorted(workdir.rglob("*")):
            if not p.is_file() or p.is_symlink() or ".git" in p.relative_to(workdir).parts:
                continue
            rel = p.relative_to(workdir).as_posix()
            raw = p.read_bytes()
            ti = tarfile.TarInfo(rel)
            ti.size = len(raw)
            tf.addfile(ti, io.BytesIO(raw))
    race_flag = "-race" if race else ""
    cgo = "1" if race else "0"
    cmd = [
        "docker", "run", "--rm", "-i", "--pull=never", "--network", "none",
        "--user", "65532:65532", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
        "--cpus", "3", "--memory", "1600m", "--pids-limit", "180",
        "--tmpfs", "/tmp:rw,exec,nosuid,size=1100m,mode=1777",
        "-e", "HOME=/tmp", "-e", "TMPDIR=/tmp", "-e", "GOCACHE=/tmp/cache",
        "-e", "GOPROXY=off", "-e", "GOSUMDB=off", "-e", "GOWORK=off",
        "-e", "GOTOOLCHAIN=local", "-e", f"CGO_ENABLED={cgo}",
        GO_IMAGE,
        "sh", "-ec",
        f"cd /tmp; mkdir src; cd src; tar xf -; go test -mod=vendor -count=1 -timeout=90s -json {race_flag} {target}",
    ]
    p = subprocess.run(cmd, input=buf.getvalue(), capture_output=True, timeout=300)
    return p.returncode, p.stdout.decode(errors="replace"), p.stderr.decode(errors="replace")


def grade(candidate_dir: str, use_docker: bool = False, race: bool = False, output_path: str = "") -> dict:
    manifest = json.loads(MANIFEST.read_text())
    assert sha256_bytes(STARTER.read_bytes()) == manifest["starterSha256"], "starter.zip fingerprint mismatch"
    assert sha256_bytes(ORACLE.read_bytes()) == manifest["oracleSha256"], "oracle_test.go.txt fingerprint mismatch"

    cand = Path(candidate_dir).resolve()
    audit = inspect_workspace(cand, manifest)
    runner = run_go_tests_docker if use_docker else run_go_tests_local
    build_runner = run_go_build_docker if use_docker else run_go_build_local

    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp) / "work"
        shutil.copytree(cand, work, symlinks=True, ignore=ignored_artifacts)

        if not audit["compliant"]:
            report = {
                "compliant": False,
                "passed": False,
                "audit": audit,
                "checks": {"L0.compliance": False},
            }
        else:
            rc_build, out_build, err_build = build_runner(work)
            rc_leg, out_leg, err_leg = runner(work, "./...", race=race)
            parsed_leg = parse_go_test_json(out_leg)
            legacy_ok = rc_leg == 0

            oracle_pkg = work / "internal/parkingcheck"
            oracle_pkg.mkdir(parents=True, exist_ok=True)
            (oracle_pkg / "oracle_test.go").write_bytes(ORACLE.read_bytes())

            rc_ora, out_ora, err_ora = runner(work, "./internal/parkingcheck", race=race)
            parsed_ora = parse_go_test_json(out_ora)
            ora_checks = {name: parsed_ora["tests"].get(name) == "pass" for name in ORACLE_TESTS}
            build_failed_set = set(parsed_leg["buildFailed"]) | set(parsed_ora["buildFailed"])
            if rc_build != 0:
                build_failed_set.add("./...")
            build_failed = sorted(build_failed_set)

            checks = {
                "L0.compliance": True,
                "L0.compile": (rc_build == 0) and (not build_failed),
                "L0.legacyAndSelfTests": legacy_ok,
                **ora_checks,
            }
            report = {
                "compliant": True,
                "passed": rc_ora == 0 and all(checks.values()),
                "audit": audit,
                "checks": checks,
                "oracleExitCode": rc_ora,
                "legacyFailedPackages": [k for k, v in parsed_leg["packages"].items() if v == "fail"],
                "diagnostics": {
                    "buildFailed": build_failed,
                    "buildStderr": (err_build or out_build)[-1500:] if rc_build else "",
                    "oracleFailures": parsed_ora["failures"],
                    "legacyStderr": err_leg[-1500:] if rc_leg else "",
                    "oracleStderr": err_ora[-1500:] if rc_ora else "",
                },
            }

    if output_path:
        Path(output_path).write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n")
    return report


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("candidate", help="Path to unpacked candidate submission directory")
    ap.add_argument("--docker", action="store_true", help="Run inside air-gapped Docker container")
    ap.add_argument("--race", action="store_true", help="Enable Go race detector on legacy, self and oracle tests")
    ap.add_argument("--out", default="", help="Optional output JSON path")
    args = ap.parse_args()
    res = grade(args.candidate, use_docker=args.docker, race=args.race, output_path=args.out)
    print(json.dumps(res["checks"], indent=2, ensure_ascii=False))
    if not res["passed"]:
        sys.exit(1)
