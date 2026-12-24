"""Two-stage black-box grader for csms-ghost (0..3 tiered scoring):
- Stage A (race=True by default): Runs all 14 protected upstream test suites + all 3 ghostcheck concurrency tests under -race.
- Stage B (race=False, CSMS_PERF_ONLY=1): Verifies strict non-race charger hot-path P95<=25ms / P99<=50ms & 1.2s concurrent push SLOs.
"""
from __future__ import annotations
import argparse, hashlib, json, os, shutil, sys, tempfile, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "bench"))
import go_checks as go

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


def is_build_artifact(rel: str) -> bool:
    name = Path(rel).name
    return name.endswith(BUILD_ARTIFACT_SUFFIXES) or "__pycache__" in Path(rel).parts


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


def has_build_failure(stdout):
    return go.parse_self_test_log(stdout)["buildFailed"]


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
            report = {"compliant": False, "passed": False, "level": 0, "audit": audit, "checks": {"L0.compliance": False}}
        else:
            build, own, proof = go.run_module(work, starter=STARTER, docker=use_docker, race=race, vendor=True, seconds=180, env={"CSMS_PERF_ONLY":"0"})
            rc_build, out_build, err_build = build
            rc_self, out_self, err_self = own
            self_ok = rc_self == 0 and proof["hasExecutedTests"] and not proof.get("missingRegressions")
            _, self_failures = parse_go_json(out_self)
            ora_dir = work / "internal/ghostcheck"
            ora_dir.mkdir(parents=True, exist_ok=True)
            (ora_dir / "oracle_test.go").write_bytes(ORACLE.read_bytes())

            # Stage A: Concurrency & attribution tests WITH -race
            rc_ora, out_ora, err_ora = go.go_run(
                work, go.test_command(True, target="./internal/ghostcheck", seconds=180, race=race),
                docker=use_docker, cgo=race, env={"CSMS_PERF_ONLY":"0"})
            parsed_a, ora_failures = parse_go_json(out_ora)

            # Stage B: Clean non-race wall-clock SLO pass for TestGhost3
            rc_perf, out_perf, err_perf = go.go_run(
                work, go.test_command(True, target="./internal/ghostcheck", seconds=180, race=False, flags=["-run", "^TestGhost3_ChargerHotPathIsolationUnderSlowPartnerAndDisk$"]),
                docker=use_docker, cgo=False, env={"CSMS_PERF_ONLY":"1"})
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
            base_ok = compile_ok and self_ok
            lvl = int(g1_ok) + int(g2_ok) + int(g3_ok) if base_ok else 0
            checks = {
                "L0.compliance": True,
                "L0.compile": compile_ok,
                "L0.existingAndSelfTestsWithRace": self_ok,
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
    if audit["compliant"]:
        report["selfTests"] = proof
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
