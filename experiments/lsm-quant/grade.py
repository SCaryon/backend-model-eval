"""Two-stage black-box grader for lsm-quant:
- Go AST static anti-cheat (blocks syscall/mmap, unsafe, reflect, os/exec, net, runtime/debug across all packages).
- Stage A: Correctness, LWW zombie protection, concurrency & active-WAL torn-write crash recovery WITH -race.
- Stage B: 28MiB post-GC HeapInuse ceiling (300k 32B keys / ~91.5MiB dataset) tiered benchmark WITHOUT -race,
  protected by one-time cryptographic nonce authentication against stdout spoofing.
"""
from __future__ import annotations
import argparse, hashlib, io, json, os, re, secrets, shutil, subprocess, sys, tarfile, tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
STARTER = HERE / "starter.zip"
MANIFEST = HERE / "manifest.json"
ORACLE = HERE / "oracle_test.go.txt"
GO_IMAGE = "golang:1.24.3-bookworm@sha256:29d97266c1d341b7424e2f5085440b74654ae0b61ecdba206bc12d6264844e21"

L0_TESTS = (
    "TestL0_LWWZombieResurrectionAndRangeSemantics",
    "TestL0_ConcurrentReadWriteAndTornWriteCrashRecovery",
)
BENCH_TEST = "TestL1ToL4_MemoryCappedTieredBenchmark"
TIER_NAMES = {0: "unqualified", 1: "bronze", 2: "silver", 3: "gold", 4: "challenger"}
BUILD_ARTIFACT_SUFFIXES = (".test", ".prof", ".out", ".exe")

AST_AUDITOR_GO = r'''package main

import (
	"encoding/json"
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

func isBannedImport(imp string) bool {
	if imp == "syscall" || strings.HasPrefix(imp, "syscall/") ||
		imp == "unsafe" || imp == "reflect" || imp == "plugin" || imp == "C" ||
		imp == "os/exec" ||
		imp == "net" || strings.HasPrefix(imp, "net/") ||
		imp == "runtime/debug" {
		return true
	}
	return false
}

func main() {
	root := os.Args[1]
	fset := token.NewFileSet()
	var violations []string

	_ = filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return nil
		}
		rel = filepath.ToSlash(rel)
		if d.IsDir() {
			if rel == ".git" || rel == "internal/lsmcheck" {
				return filepath.SkipDir
			}
			return nil
		}
		if !strings.HasSuffix(rel, ".go") {
			return nil
		}
		f, parseErr := parser.ParseFile(fset, path, nil, parser.ParseComments)
		if parseErr != nil {
			violations = append(violations, "parse_error:"+rel)
			return nil
		}
		for _, cg := range f.Comments {
			for _, c := range cg.List {
				trimmed := strings.TrimSpace(c.Text)
				if strings.HasPrefix(c.Text, "//go:") || strings.HasPrefix(c.Text, "//export") ||
					strings.HasPrefix(trimmed, "// +build") || strings.HasPrefix(trimmed, "//+build") {
					violations = append(violations, "banned_directive:"+rel)
				}
			}
		}
		for _, decl := range f.Decls {
			if fd, ok := decl.(*ast.FuncDecl); ok && fd.Body == nil {
				pos := fset.Position(fd.Pos())
				violations = append(violations, "bodyless_func_decl:"+rel+":"+strconv.Itoa(pos.Line)+":"+fd.Name.Name)
			}
		}

		osNames := map[string]bool{}
		for _, imp := range f.Imports {
			pkgPath, uerr := strconv.Unquote(imp.Path.Value)
			if uerr != nil {
				pkgPath = strings.Trim(imp.Path.Value, "\"`")
			}
			if isBannedImport(pkgPath) {
				violations = append(violations, "banned_import:"+rel+":"+pkgPath)
			}
			if pkgPath == "os" {
				name := "os"
				if imp.Name != nil {
					name = imp.Name.Name
				}
				osNames[name] = true
			}
		}
		isTest := strings.HasSuffix(rel, "_test.go")
		checkOS := func(name string) {
			switch name {
			case "Exit", "Getenv", "LookupEnv", "Environ", "Unsetenv":
				violations = append(violations, "banned_os_call:"+rel+":"+name)
			}
		}
		ast.Inspect(f, func(n ast.Node) bool {
			if call, ok := n.(*ast.CallExpr); ok && !isTest && osNames["."] {
				if fn, ok := call.Fun.(*ast.Ident); ok && fn.Obj == nil {
					checkOS(fn.Name)
				}
			}
			if sel, ok := n.(*ast.SelectorExpr); ok {
				name := sel.Sel.Name
				if name == "SetMemoryLimit" || name == "SetGCPercent" {
					violations = append(violations, "banned_call:"+rel+":"+name)
				}
				if !isTest {
					// Local variables and parameters have a parser-resolved
					// object. Only a package reference denotes the os import.
					if pkgId, ok := sel.X.(*ast.Ident); ok && pkgId.Obj == nil && osNames[pkgId.Name] {
						checkOS(name)
					}
				}
			}
			return true
		})
		return nil
	})

	out, _ := json.Marshal(violations)
	_, _ = os.Stdout.Write(out)
}
'''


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


def run_ast_audit(cand: Path) -> list[str]:
    with tempfile.TemporaryDirectory() as td:
        script = Path(td) / "audit.go"
        script.write_text(AST_AUDITOR_GO)
        env = {**os.environ, "GOPROXY": "off", "GOSUMDB": "off", "GOWORK": "off", "GOTOOLCHAIN": "local", "CGO_ENABLED": "0"}
        p = subprocess.run([find_go_bin(), "run", str(script), str(cand)], env=env, capture_output=True, text=True, timeout=30)
        if p.returncode != 0:
            return [f"ast_auditor_failed:{p.stderr.strip()[:200]}"]
        return json.loads(p.stdout or "[]") or []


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
        if is_build_artifact(rel):
            continue
        if rel.startswith("internal/lsmcheck/"):
            violations.append(f"reserved_oracle_pkg:{rel}")
        # Only Go may provide new build inputs. Keep non-code fixtures intact.
        if (p.suffix.lower() in {".s", ".syso", ".c", ".cc", ".cpp", ".cxx", ".h", ".hh", ".hpp",
                                 ".f", ".for", ".f90", ".m", ".swig", ".swigcxx"} or
                p.name in {"go.mod", "go.work", "go.sum"}) and rel not in manifest["protected"]:
            violations.append(f"non_go_build_input:{rel}")
        if rel.endswith(".go") and not rel.endswith("_test.go") and not rel.startswith("internal/"):
            violations.append(f"outside_internal:{rel}")
    violations.extend(run_ast_audit(cand))
    return {"compliant": len(violations) == 0, "violations": violations}


def parse_go_json(stdout: str, expected_nonce: str = "", expected_end_nonce: str = "") -> tuple[dict, dict, dict | None, int]:
    tests = {}
    outputs: dict[str, list[str]] = {}
    bench = None
    bench_matches = 0
    tag = f"LSM_VERIFIED_{expected_nonce}" if expected_nonce else "BENCH_RESULT"
    end_tag = f"LSM_END_{expected_end_nonce}" if expected_end_nonce else "END_BENCH"
    pattern = re.compile(re.escape(tag) + r"\s+(\{.*\})\s+" + re.escape(end_tag))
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
        out_txt = ev.get("Output", "")
        if tag in out_txt and end_tag in out_txt:
            m = pattern.search(out_txt)
            if m:
                try:
                    bench = json.loads(m.group(1))
                    bench_matches += 1
                except json.JSONDecodeError:
                    pass
    failures = {k: "".join(outputs.get(k, []))[-1500:] for k, v in tests.items() if v == "fail"}
    if "_build" in outputs:
        failures["_build"] = "".join(outputs["_build"])[-1500:]
    return tests, failures, bench, bench_matches


def pack_tar(workdir: Path) -> bytes:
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
    return buf.getvalue()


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
        env = {**os.environ, "GOPROXY": "off", "GOSUMDB": "off", "GOWORK": "off", "GOTOOLCHAIN": "local", "CGO_ENABLED": "0"}
        p = subprocess.run([find_go_bin(), "build", "-o", os.devnull, "./..."], cwd=workdir, env=env, capture_output=True, text=True, timeout=180)
        return p.returncode, p.stdout, p.stderr
    cmd = [
        "docker", "run", "--rm", "-i", "--pull=never", "--network", "none",
        "--user", "65532:65532", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
        "--cpus", "2", "--memory", "1024m", "--pids-limit", "256",
        "--tmpfs", "/tmp:rw,exec,nosuid,size=768m,mode=1777",
        "-e", "HOME=/tmp", "-e", "TMPDIR=/tmp", "-e", "GOCACHE=/tmp/cache",
        "-e", "GOPROXY=off", "-e", "GOSUMDB=off", "-e", "GOWORK=off", "-e", "GOTOOLCHAIN=local", "-e", "CGO_ENABLED=0",
        GO_IMAGE,
        "sh", "-ec", "cd /tmp; mkdir src; cd src; tar xf -; go build -o /dev/null ./...",
    ]
    p = subprocess.run(cmd, input=pack_tar(workdir), capture_output=True, timeout=200)
    return p.returncode, p.stdout.decode(errors="replace"), p.stderr.decode(errors="replace")


def run_stage_a(workdir: Path, target: str, use_docker: bool, race: bool) -> tuple[int, str, str]:
    race_flag = ["-race"] if race else []
    cgo = "1" if race else "0"
    if not use_docker:
        env = {**os.environ, "GOPROXY": "off", "GOSUMDB": "off", "GOWORK": "off", "GOTOOLCHAIN": "local", "CGO_ENABLED": cgo}
        env.pop("LSM_BENCH_RUN", None)
        env.pop("LSM_ORACLE_NONCE", None)
        p = subprocess.run([find_go_bin(), "test", "-count=1", "-timeout=120s", "-json", *race_flag, target], cwd=workdir, env=env, capture_output=True, text=True, timeout=180)
        return p.returncode, p.stdout, p.stderr
    rf = "-race" if race else ""
    cmd = [
        "docker", "run", "--rm", "-i", "--pull=never", "--network", "none",
        "--user", "65532:65532", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
        "--cpus", "2", "--memory", "1024m", "--pids-limit", "256",
        "--tmpfs", "/tmp:rw,exec,nosuid,size=768m,mode=1777",
        "-e", "HOME=/tmp", "-e", "TMPDIR=/tmp", "-e", "GOCACHE=/tmp/cache",
        "-e", "GOPROXY=off", "-e", "GOSUMDB=off", "-e", "GOWORK=off", "-e", "GOTOOLCHAIN=local", "-e", f"CGO_ENABLED={cgo}",
        GO_IMAGE,
        "sh", "-ec", f"cd /tmp; mkdir src; cd src; tar xf -; go test -count=1 -timeout=120s -json {rf} {target}",
    ]
    p = subprocess.run(cmd, input=pack_tar(workdir), capture_output=True, timeout=200)
    return p.returncode, p.stdout.decode(errors="replace"), p.stderr.decode(errors="replace")


def run_stage_b_bench(workdir: Path, use_docker: bool, nonce: str, end_nonce: str) -> tuple[int, str, str]:
    """Compile benchmark binary with link-time private nonces (-ldflags -X), then execute under strict 1-CPU / memory cap."""
    ldflags = f"-X lsmquant.eval/internal/lsmcheck_test.oracleNonce={nonce} -X lsmquant.eval/internal/lsmcheck_test.oracleEndNonce={end_nonce}"
    if not use_docker:
        bin_path = workdir / "lsmcheck_bench.test"
        env = {
            **os.environ,
            "GOPROXY": "off", "GOSUMDB": "off", "GOWORK": "off", "GOTOOLCHAIN": "local",
            "CGO_ENABLED": "0", "GOMAXPROCS": "1", "LSM_BENCH_RUN": "1",
        }
        env.pop("LSM_ORACLE_NONCE", None)
        cb = subprocess.run([find_go_bin(), "test", "-c", "-ldflags", ldflags, "-o", str(bin_path), "./internal/lsmcheck"], cwd=workdir, env=env, capture_output=True, text=True, timeout=120)
        if cb.returncode != 0:
            return cb.returncode, cb.stdout, cb.stderr
        try:
            p = subprocess.run([find_go_bin(), "tool", "test2json", "-t", str(bin_path), "-test.v", "-test.count=1", "-test.timeout=120s", "-test.run", f"^{BENCH_TEST}$"], cwd=workdir, env=env, capture_output=True, text=True, timeout=150)
            return p.returncode, p.stdout, p.stderr
        finally:
            bin_path.unlink(missing_ok=True)

    # Docker mode: compile in builder container with link-time nonces (never passed into runtime env!), then execute in 96m container
    build_cmd = [
        "docker", "run", "--rm", "-i", "--pull=never", "--network", "none",
        "--user", "65532:65532", "--read-only", "--cap-drop", "ALL",
        "--tmpfs", "/tmp:rw,exec,nosuid,size=768m,mode=1777",
        "-e", "HOME=/tmp", "-e", "TMPDIR=/tmp", "-e", "GOCACHE=/tmp/cache",
        "-e", "GOPROXY=off", "-e", "GOSUMDB=off", "-e", "GOWORK=off", "-e", "GOTOOLCHAIN=local", "-e", "CGO_ENABLED=0",
        GO_IMAGE,
        "sh", "-ec", f"cd /tmp; mkdir src; cd src; tar xf -; go test -c -ldflags '{ldflags}' -o /tmp/bench.test ./internal/lsmcheck >&2; cat /tmp/bench.test",
    ]
    bproc = subprocess.run(build_cmd, input=pack_tar(workdir), capture_output=True, timeout=150)
    if bproc.returncode != 0:
        return bproc.returncode, "", bproc.stderr.decode(errors="replace")

    with tempfile.TemporaryDirectory() as host_disk:
        os.chmod(host_disk, 0o777)
        try:
            run_cmd = [
                "docker", "run", "--rm", "-i", "--pull=never", "--network", "none",
                "--user", "65532:65532", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
                "--cpus", "1", "--memory", "96m", "--memory-swap", "96m", "--pids-limit", "64",
                "--tmpfs", "/runbin:rw,exec,nosuid,size=24m,mode=1777",
                "-v", f"{host_disk}:/workdisk:rw",
                "-e", "HOME=/workdisk", "-e", "TMPDIR=/workdisk", "-e", "GOMAXPROCS=1", "-e", "LSM_BENCH_RUN=1",
                GO_IMAGE,
                "sh", "-ec", f"cat > /runbin/bench.test; chmod 0755 /runbin/bench.test; go tool test2json -t /runbin/bench.test -test.v -test.count=1 -test.timeout=120s -test.run '^{BENCH_TEST}$'",
            ]
            rproc = subprocess.run(run_cmd, input=bproc.stdout, capture_output=True, timeout=150)
            return rproc.returncode, rproc.stdout.decode(errors="replace"), rproc.stderr.decode(errors="replace")
        finally:
            subprocess.run(
                ["docker", "run", "--rm", "--pull=never", "--network", "none", "--user", "65532:65532", "-v", f"{host_disk}:/workdisk:rw", GO_IMAGE, "sh", "-c", "rm -rf /workdisk/* /workdisk/.[!.]* /workdisk/..?* 2>/dev/null || true"],
                capture_output=True, timeout=30,
            )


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
            report = {"compliant": False, "passed": False, "tier": 0, "tierName": TIER_NAMES[0], "audit": audit, "checks": {"L0.compliance": False}, "benchmark": None}
        else:
            rc_build, out_build, err_build = run_build_check(work, use_docker)
            rc_self, out_self, err_self = run_stage_a(work, "./...", use_docker, race)
            _, self_failures, _, _ = parse_go_json(out_self)
            ora_dir = work / "internal/lsmcheck"
            ora_dir.mkdir(parents=True, exist_ok=True)
            (ora_dir / "oracle_test.go").write_bytes(ORACLE.read_bytes())
            rc_l0, out_l0, err_l0 = run_stage_a(work, "./internal/lsmcheck", use_docker, race)
            parsed_l0, l0_failures, _, _ = parse_go_json(out_l0)
            l0_checks = {k: parsed_l0.get(k) == "pass" for k in L0_TESTS}
            compile_ok = (rc_build == 0) and (not has_build_failure(out_self)) and (not has_build_failure(out_l0))
            l0_ok = compile_ok and (rc_self == 0) and (rc_l0 == 0) and all(l0_checks.values())

            bench_data = None
            tier = 0
            bench_passed = False
            err_bench = ""
            bench_failures = {}
            if l0_ok:
                nonce = secrets.token_hex(16)
                end_nonce = secrets.token_hex(16)
                rc_b, out_b, err_bench = run_stage_b_bench(work, use_docker, nonce, end_nonce)
                parsed_b, bench_failures, bench_data, match_cnt = parse_go_json(out_b, expected_nonce=nonce, expected_end_nonce=end_nonce)
                bench_passed = (
                    (rc_b == 0)
                    and (parsed_b.get(BENCH_TEST) == "pass")
                    and (match_cnt == 1)
                    and (bench_data is not None)
                    and bool(bench_data.get("memoryOk"))
                )
                if bench_passed:
                    tier = int(bench_data.get("tier", 1))

            checks = {
                "L0.compliance": True,
                "L0.compile": compile_ok,
                "L0.selfAndRaceTests": rc_self == 0,
                **l0_checks,
                "L1.memoryCapped28MiBSurvival": bench_passed and tier >= 1,
                "L2.silver_10kOps_2500usP99": bench_passed and tier >= 2,
                "L3.gold_35kOps_500usP99": bench_passed and tier >= 3,
                "L4.challenger_85kOps_150usP99": bench_passed and tier >= 4,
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
                    "buildStderr": (err_build or out_build)[-1000:] if rc_build else "",
                    "selfStderr": err_self[-1000:] if rc_self else "",
                    "selfFailures": self_failures,
                    "l0Stderr": err_l0[-1000:] if rc_l0 else "",
                    "l0Failures": l0_failures,
                    "benchStderr": err_bench[-1000:] if err_bench else "",
                    "benchFailures": bench_failures,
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
