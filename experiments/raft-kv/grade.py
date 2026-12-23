"""Offline black-box grader for raft-kv (Go AST anti-cheat + race detector ON by default + WGL linearizability)."""
from __future__ import annotations
import argparse, hashlib, io, json, os, shutil, subprocess, sys, tarfile, tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
STARTER = HERE / "starter.zip"
MANIFEST = HERE / "manifest.json"
ORACLE = HERE / "oracle_test.go.txt"
GO_IMAGE = "golang:1.24.3-bookworm@sha256:29d97266c1d341b7424e2f5085440b74654ae0b61ecdba206bc12d6264844e21"
ORACLE_TESTS = (
    "TestOracleSelfCheckLinearizabilitySolver",
    "TestL1_ElectionAndMinorityLeaderStaleReadTrap",
    "TestL2_Figure8PartitionAndCrashPersistence",
    "TestL3_SnapshotCompactionAndInstallSnapshotRace",
    "TestL4_UnreliableChaosPartitionLinearizability",
)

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

func isStringLit(e ast.Expr) bool {
	bl, ok := e.(*ast.BasicLit)
	return ok && bl.Kind == token.STRING
}

func isAllowedSentinelCall(expr ast.Expr, imports map[string]string, dots map[string]bool) bool {
	call, ok := expr.(*ast.CallExpr)
	if !ok || len(call.Args) != 1 || !isStringLit(call.Args[0]) || call.Ellipsis.IsValid() {
		return false
	}
	if fn, ok := call.Fun.(*ast.Ident); ok && fn.Obj == nil {
		return (dots["errors"] && fn.Name == "New") || (dots["fmt"] && fn.Name == "Errorf")
	}
	sel, ok := call.Fun.(*ast.SelectorExpr)
	if !ok {
		return false
	}
	pkgIdent, ok := sel.X.(*ast.Ident)
	if !ok || pkgIdent.Obj != nil {
		return false
	}
	return (imports[pkgIdent.Name] == "errors" && sel.Sel.Name == "New") ||
		(imports[pkgIdent.Name] == "fmt" && sel.Sel.Name == "Errorf")
}

func isStaticTypeRef(e ast.Expr) bool {
	switch t := e.(type) {
	case *ast.Ident:
		return true
	case *ast.SelectorExpr:
		id, ok := t.X.(*ast.Ident)
		return ok && id.Obj == nil
	default:
		return false
	}
}

// isPureInterfaceAssertionRHS allows only: nil, (*T)(nil), T{}, &T{} (no function calls or side effects).
func isPureInterfaceAssertionRHS(expr ast.Expr) bool {
	switch v := expr.(type) {
	case *ast.Ident:
		return v.Name == "nil" && v.Obj == nil
	case *ast.CompositeLit:
		return len(v.Elts) == 0 && isStaticTypeRef(v.Type)
	case *ast.UnaryExpr:
		if v.Op == token.AND {
			cl, ok := v.X.(*ast.CompositeLit)
			return ok && len(cl.Elts) == 0 && isStaticTypeRef(cl.Type)
		}
		return false
	case *ast.CallExpr:
		if len(v.Args) != 1 || v.Ellipsis.IsValid() {
			return false
		}
		arg, ok := v.Args[0].(*ast.Ident)
		if !ok || arg.Name != "nil" || arg.Obj != nil {
			return false
		}
		par, ok := v.Fun.(*ast.ParenExpr)
		if !ok {
			return false
		}
		star, ok := par.X.(*ast.StarExpr)
		return ok && isStaticTypeRef(star.X)
	default:
		return false
	}
}

var allowedNonTestStd = map[string]bool{
	"bytes": true, "cmp": true, "container/heap": true, "container/list": true, "container/ring": true,
	"context": true, "crypto/hmac": true, "crypto/md5": true, "crypto/rand": true, "crypto/sha1": true,
	"crypto/sha256": true, "crypto/sha512": true, "encoding": true, "encoding/ascii85": true,
	"encoding/base32": true, "encoding/base64": true, "encoding/binary": true, "encoding/csv": true,
	"encoding/gob": true, "encoding/hex": true, "encoding/json": true, "errors": true, "fmt": true,
	"encoding/asn1": true, "encoding/pem": true, "encoding/xml": true, "crypto/sha3": true,
	"hash": true, "hash/adler32": true, "hash/crc32": true, "hash/crc64": true, "hash/fnv": true,
	"hash/maphash": true, "io": true, "maps": true, "math": true, "math/big": true, "math/bits": true,
	"math/cmplx": true, "math/rand": true, "math/rand/v2": true, "slices": true, "sort": true,
	"strconv": true, "strings": true, "sync": true, "sync/atomic": true, "time": true,
	"unicode": true, "unicode/utf16": true, "unicode/utf8": true,
}

func isAllowedImport(imp string, isTest bool) bool {
	if strings.HasPrefix(imp, "raftkv.eval/") {
		return true
	}
	if allowedNonTestStd[imp] {
		return true
	}
	if isTest && (imp == "testing" || imp == "testing/iotest" || imp == "testing/quick" || imp == "runtime") {
		return true
	}
	return false
}

type parsedPkgFile struct {
	rel  string
	file *ast.File
}

func main() {
	root := os.Args[1]
	fset := token.NewFileSet()
	var violations []string
	pkgTopVars := map[string]map[string]bool{}
	pkgTopSpecs := map[string]map[*ast.ValueSpec]bool{}
	pkgFiles := map[string][]parsedPkgFile{}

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
			if rel == ".git" || rel == "internal/cluster" || rel == "internal/raftcheck" {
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
		isTest := strings.HasSuffix(rel, "_test.go")
		imports := map[string]string{}
		dots := map[string]bool{}
		for _, imp := range f.Imports {
			pkgPath, uerr := strconv.Unquote(imp.Path.Value)
			if uerr != nil {
				pkgPath = strings.Trim(imp.Path.Value, "\"`")
			}
			if !isAllowedImport(pkgPath, isTest) {
				violations = append(violations, "banned_import:"+rel+":"+pkgPath)
			}
			if pkgPath == "errors" || pkgPath == "fmt" {
				name := pkgPath
				if imp.Name != nil {
					name = imp.Name.Name
				}
				if name == "." {
					dots[pkgPath] = true
				} else {
					imports[name] = pkgPath
				}
			}
		}

		for _, decl := range f.Decls {
			if fd, ok := decl.(*ast.FuncDecl); ok && fd.Body == nil {
				pos := fset.Position(fd.Pos())
				violations = append(violations, "bodyless_func_decl:"+rel+":"+strconv.Itoa(pos.Line)+":"+fd.Name.Name)
			}
		}

		if isTest {
			return nil
		}

		pkgDir := filepath.ToSlash(filepath.Dir(rel))
		if pkgTopVars[pkgDir] == nil {
			pkgTopVars[pkgDir] = map[string]bool{}
			pkgTopSpecs[pkgDir] = map[*ast.ValueSpec]bool{}
		}
		pkgFiles[pkgDir] = append(pkgFiles[pkgDir], parsedPkgFile{rel: rel, file: f})

		for _, decl := range f.Decls {
			if fd, ok := decl.(*ast.FuncDecl); ok && fd.Recv == nil && fd.Name.Name == "init" {
				pos := fset.Position(fd.Pos())
				violations = append(violations, "banned_init_func:"+rel+":"+strconv.Itoa(pos.Line))
				continue
			}
			gd, ok := decl.(*ast.GenDecl)
			if !ok || gd.Tok != token.VAR {
				continue
			}
			for _, spec := range gd.Specs {
				vs, ok := spec.(*ast.ValueSpec)
				if !ok {
					continue
				}
				for idx, ident := range vs.Names {
					pos := fset.Position(ident.Pos())
					if ident.Name == "_" {
						if vs.Type == nil || idx >= len(vs.Values) || !isPureInterfaceAssertionRHS(vs.Values[idx]) {
							violations = append(violations, "invalid_blank_var:"+rel+":"+strconv.Itoa(pos.Line))
						}
						continue
					}
					if vs.Type == nil && idx < len(vs.Values) && isAllowedSentinelCall(vs.Values[idx], imports, dots) {
						pkgTopVars[pkgDir][ident.Name] = true
						pkgTopSpecs[pkgDir][vs] = true
						continue
					}
					violations = append(violations, "mutable_package_global:"+rel+":"+strconv.Itoa(pos.Line)+":"+ident.Name)
				}
			}
		}
		return nil
	})

	// Second pass: forbid reassigning or taking the address of any top-level sentinel variable across the package
	for pkgDir, files := range pkgFiles {
		topVars := pkgTopVars[pkgDir]
		topSpecs := pkgTopSpecs[pkgDir]
		if len(topVars) == 0 {
			continue
		}
		isTopSentinel := func(id *ast.Ident) bool {
			if !topVars[id.Name] {
				return false
			}
			if id.Obj == nil {
				return true
			}
			vs, ok := id.Obj.Decl.(*ast.ValueSpec)
			return ok && topSpecs[vs]
		}
		for _, pf := range files {
			ast.Inspect(pf.file, func(n ast.Node) bool {
				switch s := n.(type) {
				case *ast.AssignStmt:
					if s.Tok == token.DEFINE {
						return true
					}
					for _, lhs := range s.Lhs {
						if id, ok := ast.Unparen(lhs).(*ast.Ident); ok && isTopSentinel(id) {
							pos := fset.Position(id.Pos())
							violations = append(violations, "mutated_sentinel_global:"+pf.rel+":"+strconv.Itoa(pos.Line)+":"+id.Name)
						}
					}
				case *ast.RangeStmt:
					if s.Tok == token.ASSIGN {
						for _, lhs := range []ast.Expr{s.Key, s.Value} {
							if id, ok := ast.Unparen(lhs).(*ast.Ident); ok && isTopSentinel(id) {
								pos := fset.Position(id.Pos())
								violations = append(violations, "mutated_sentinel_global:"+pf.rel+":"+strconv.Itoa(pos.Line)+":"+id.Name)
							}
						}
					}
				case *ast.IncDecStmt:
					if id, ok := ast.Unparen(s.X).(*ast.Ident); ok && isTopSentinel(id) {
						pos := fset.Position(id.Pos())
						violations = append(violations, "mutated_sentinel_global:"+pf.rel+":"+strconv.Itoa(pos.Line)+":"+id.Name)
					}
				case *ast.UnaryExpr:
					if s.Op == token.AND {
						if id, ok := ast.Unparen(s.X).(*ast.Ident); ok && isTopSentinel(id) {
							pos := fset.Position(id.Pos())
							violations = append(violations, "address_of_sentinel_global:"+pf.rel+":"+strconv.Itoa(pos.Line)+":"+id.Name)
						}
					}
				}
				return true
			})
		}
	}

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


def run_ast_audit(cand: Path) -> list[str]:
    with tempfile.TemporaryDirectory() as td:
        script = Path(td) / "audit.go"
        script.write_text(AST_AUDITOR_GO)
        env = {**os.environ, "GOPROXY": "off", "GOSUMDB": "off", "GOWORK": "off", "GOTOOLCHAIN": "local", "CGO_ENABLED": "0"}
        p = subprocess.run([find_go_bin(), "run", str(script), str(cand)], env=env, capture_output=True, text=True, timeout=30)
        if p.returncode != 0:
            return [f"ast_auditor_failed:{p.stderr.strip()[:200]}"]
        res = json.loads(p.stdout or "[]")
        return res or []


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
        if rel.startswith("internal/cluster/") and rel not in manifest["protected"]:
            violations.append(f"extra_file_in_cluster:{rel}")
        if rel.startswith("internal/raftcheck/"):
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


def ignore_copy(directory: str, contents: list[str]) -> set[str]:
    ignored = {".git", "__pycache__"}
    for item in contents:
        if item.endswith(BUILD_ARTIFACT_SUFFIXES):
            ignored.add(item)
    return ignored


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
        p = subprocess.run([find_go_bin(), "build", "-o", os.devnull, "./..."], cwd=workdir, env=env, capture_output=True, text=True, timeout=240)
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
        "-e", "GOPROXY=off", "-e", "GOSUMDB=off", "-e", "GOWORK=off", "-e", "GOTOOLCHAIN=local", "-e", "CGO_ENABLED=0",
        GO_IMAGE,
        "sh", "-ec", "cd /tmp; mkdir src; cd src; tar xf -; go build -o /dev/null ./...",
    ]
    p = subprocess.run(cmd, input=buf.getvalue(), capture_output=True, timeout=260)
    return p.returncode, p.stdout.decode(errors="replace"), p.stderr.decode(errors="replace")


def run_go(workdir: Path, target: str, use_docker: bool, race: bool) -> tuple[int, str, str]:
    race_flag = ["-race"] if race else []
    cgo = "1" if race else "0"
    if not use_docker:
        env = {**os.environ, "GOPROXY": "off", "GOSUMDB": "off", "GOWORK": "off", "GOTOOLCHAIN": "local", "CGO_ENABLED": cgo}
        p = subprocess.run([find_go_bin(), "test", "-count=1", "-timeout=150s", "-json", *race_flag, target], cwd=workdir, env=env, capture_output=True, text=True, timeout=240)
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
    cmd = [
        "docker", "run", "--rm", "-i", "--pull=never", "--network", "none",
        "--user", "65532:65532", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
        "--cpus", "3", "--memory", "1500m", "--pids-limit", "256",
        "--tmpfs", "/tmp:rw,exec,nosuid,size=1000m,mode=1777",
        "-e", "HOME=/tmp", "-e", "TMPDIR=/tmp", "-e", "GOCACHE=/tmp/cache",
        "-e", "GOPROXY=off", "-e", "GOSUMDB=off", "-e", "GOWORK=off", "-e", "GOTOOLCHAIN=local", "-e", f"CGO_ENABLED={cgo}",
        GO_IMAGE,
        "sh", "-ec", f"cd /tmp; mkdir src; cd src; tar xf -; go test -count=1 -timeout=150s -json {rf} {target}",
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
            rc_self, out_self, err_self = run_go(work, "./...", use_docker, race)
            _, self_failures = parse_go_json(out_self)
            ora_dir = work / "internal/raftcheck"
            ora_dir.mkdir(parents=True, exist_ok=True)
            (ora_dir / "oracle_test.go").write_bytes(ORACLE.read_bytes())
            rc_ora, out_ora, err_ora = run_go(work, "./internal/raftcheck", use_docker, race)
            parsed, ora_failures = parse_go_json(out_ora)
            ora_checks = {k: parsed.get(k) == "pass" for k in ORACLE_TESTS}
            compile_ok = (rc_build == 0) and (not has_build_failure(out_self)) and (not has_build_failure(out_ora))
            checks = {"L0.compliance": True, "L0.compile": compile_ok, "L0.selfAndRaceTests": rc_self == 0, **ora_checks}
            lvl = 0
            if checks["L0.compliance"] and checks["L0.compile"] and checks["L0.selfAndRaceTests"]:
                for idx, k in enumerate(ORACLE_TESTS[1:], start=1):
                    if checks[k]:
                        lvl = idx
                    else:
                        break
            report = {
                "compliant": True,
                "passed": all(checks.values()) and rc_ora == 0,
                "level": lvl,
                "audit": audit,
                "checks": checks,
                "diagnostics": {
                    "buildStderr": (err_build or out_build)[-1200:] if rc_build else "",
                    "selfStderr": err_self[-1200:] if rc_self else "",
                    "selfFailures": self_failures,
                    "oracleStderr": err_ora[-1200:] if rc_ora else "",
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
    ap.add_argument("--no-race", action="store_true", help="Disable Go race detector (enabled by default)")
    ap.add_argument("--out", default="")
    args = ap.parse_args()
    res = grade(args.candidate, use_docker=args.docker, race=not args.no_race, out_path=args.out)
    print(json.dumps({"level": res["level"], "passed": res["passed"], "checks": res["checks"]}, indent=2))
    if not res["passed"]:
        sys.exit(1)
