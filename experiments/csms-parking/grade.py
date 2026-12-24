"""Offline black-box grader for csms-parking (supports air-gapped Docker and local Go toolchains)."""
import argparse, hashlib, json, os, shutil, sys, tempfile, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "bench"))
import go_checks as go
BUILD_ARTIFACT_SUFFIXES = (".test", ".prof", ".out", ".exe")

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


def run_go_tests_local(workdir, target, race=False, *, run=""):
    flags = ["-run", run] if run else []
    cmd = go.test_command(True, race=race, target=target, seconds=90, flags=flags)
    return go.go_run(workdir, cmd, docker=False, cgo=race)


def grade(candidate_dir: str, use_docker: bool = False, race: bool = False, output_path: str = "") -> dict:
    manifest = json.loads(MANIFEST.read_text())
    assert sha256_bytes(STARTER.read_bytes()) == manifest["starterSha256"], "starter.zip fingerprint mismatch"
    assert sha256_bytes(ORACLE.read_bytes()) == manifest["oracleSha256"], "oracle_test.go.txt fingerprint mismatch"

    cand = Path(candidate_dir).resolve()
    audit = inspect_workspace(cand, manifest)

    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp) / "work"
        shutil.copytree(cand, work, symlinks=True, ignore=shutil.ignore_patterns(".git"))

        if not audit["compliant"]:
            report = {
                "compliant": False,
                "passed": False,
                "audit": audit,
                "checks": {"L0.compliance": False},
            }
        else:
            build, own, proof = go.run_module(work, starter=STARTER, docker=use_docker, race=race, vendor=True, seconds=90)
            rc_build, out_build, err_build = build
            rc_leg, out_leg, err_leg = own
            self_ok = rc_leg == 0 and proof["hasExecutedTests"] and not proof.get("missingRegressions")
            parsed_leg = parse_go_test_json(out_leg)
            legacy_ok = self_ok

            oracle_pkg = work / "internal/parkingcheck"
            oracle_pkg.mkdir(parents=True, exist_ok=True)
            (oracle_pkg / "oracle_test.go").write_bytes(ORACLE.read_bytes())

            rc_ora, out_ora, err_ora = go.go_run(
                work, go.test_command(True, target="./internal/parkingcheck", seconds=90, race=race),
                docker=use_docker, cgo=race)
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

    if audit["compliant"]:
        report["selfTests"] = proof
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
