"""Evidence of incremental tests and notes for the multi-module Go tasks."""
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import tempfile


# Only this fixed parser runs on the host. Submitted source is data on stdin.
# A declaration alone never counts: its package and test name must have passed
# in the submitted (not hidden) suite inside the grader container.
TEST_DECLARATIONS = r'''
package main

import (
    "encoding/json"
    "go/ast"
    "go/build"
    "io"
    "path/filepath"
    "go/parser"
    "go/token"
    "os"
    "strings"
)

func nonempty(body *ast.BlockStmt) bool {
    if body == nil { return false }
    for _, stmt := range body.List {
        switch part := stmt.(type) {
        case *ast.EmptyStmt:
        case *ast.BlockStmt:
            if nonempty(part) { return true }
        default:
            return true
        }
    }
    return false
}

func main() {
    ctx := build.Default
    ctx.GOOS = "linux"
    ctx.CgoEnabled = os.Getenv("TEST_CGO") == "1"
    if os.Getenv("TEST_RACE") == "1" { ctx.BuildTags = []string{"race"} }
    var files map[string]string
    if err := json.NewDecoder(os.Stdin).Decode(&files); err != nil { panic(err) }
    names := make(map[string][]string)
    for path, source := range files {
        ctx.OpenFile = func(string)(io.ReadCloser,error) { return io.NopCloser(strings.NewReader(source)),nil }
        dir, file := filepath.Split(path)
        if ok, err := ctx.MatchFile(dir,file); err != nil || !ok { continue }
        f, err := parser.ParseFile(token.NewFileSet(), path, source, parser.SkipObjectResolution)
        if err != nil { continue }
        for _, decl := range f.Decls {
            fn, ok := decl.(*ast.FuncDecl)
            if !ok || fn.Recv != nil || !nonempty(fn.Body) ||
                !strings.HasPrefix(fn.Name.Name, "Test") { continue }
            names[path] = append(names[path], fn.Name.Name)
        }
    }
    if err := json.NewEncoder(os.Stdout).Encode(names); err != nil { panic(err) }
}
'''


def test_declarations(files, *, race=False, cgo=False):
    if not files:
        return {}
    go = os.environ.get("GO_BIN") or shutil.which("go")
    if not go:
        raise RuntimeError("Go parser unavailable")
    env = {k: os.environ[k] for k in ("PATH", "HOME", "TMPDIR", "GOCACHE") if k in os.environ}
    env.update(GOWORK="off", GOPROXY="off", GOSUMDB="off", GOTOOLCHAIN="local", GOENV="off", CGO_ENABLED="0")
    env.update(TEST_CGO=str(int(cgo)), TEST_RACE=str(int(race)))
    with tempfile.TemporaryDirectory() as tmp:
        helper = Path(tmp) / "declarations.go"
        helper.write_text(TEST_DECLARATIONS)
        return json.loads(subprocess.check_output(
            [go, "run", helper], cwd=tmp, env=env, input=json.dumps(files).encode(), timeout=90))


def new_passed_tests(src, starter, cases, *, race=False, cgo=False):
    modules = {}
    for path, body in starter.items():
        if PurePosixPath(path).name != "go.mod" or path.startswith(("vendor/", "third_party/")):
            continue
        match = re.search(r"(?m)^module\s+(\S+)", body.decode("utf-8"))
        if match:
            modules[PurePosixPath(path).parent] = match[1].strip('"')
    tests, packages = {}, {}
    for f in src.rglob("*_test.go"):
        name = f.relative_to(src).as_posix()
        path = PurePosixPath(name)
        if any(part in ("testdata", "vendor", "third_party") or part.startswith((".", "_"))
               for part in path.parts) or not f.is_file():
            continue
        module = next((m for m in path.parents if m in modules), None)
        if module is None:
            continue
        packages[name] = "/".join((modules[module], *path.parent.relative_to(module).parts))
        tests[name] = f.read_text(errors="replace")
    if not tests.keys() - starter.keys():
        return []
    declarations = test_declarations(tests, race=race, cgo=cgo)
    known = {packages[path]+"/"+name for path in declarations if path in starter
             for name in declarations[path]}
    roots = sorted(set(packages.values()), key=len, reverse=True)
    by_package = {}
    for name, status in cases.items():
        owner = next((pkg for pkg in roots if name.startswith(pkg + "/")),None)
        if owner:
            by_package.setdefault(owner,{})[name[len(owner)+1:]] = status
    def executed(pkg, name):
        suite = by_package.get(pkg,{})
        if suite.get(name) != "pass":
            return False
        children = [t for t in suite if t.startswith(name + "/")]
        return not children or any(suite[t] == "pass" and not any(
            u.startswith(t + "/") for u in children) for t in children)
    return sorted({packages[path]+"/"+name for path in declarations if path not in starter
                   for name in declarations[path] if executed(packages[path],name)} - known)


def text_body(data):
    try:
        return b"\0" not in data and bool(data.decode("utf-8-sig").strip())
    except UnicodeError:
        return False


def evidence(src, starter, cases, appended, *, cgo=False):
    passed = new_passed_tests(src, starter, cases, cgo=cgo)
    notes = list(appended)
    for f in src.rglob("*.md"):
        path = f.relative_to(src)
        if (path.as_posix() in starter or not f.is_file() or
                any(part in ("vendor", "third_party", "testdata") or part.startswith(".")
                    for part in path.parts)):
            continue
        if text_body(f.read_bytes()):
            notes.append(path.as_posix())
    return {"passedNewTests": passed, "notes": sorted(notes)}


def missing_regressions(starter, cases, *, race=False, cgo=False):
    """Check protected top-level tests by module + package, never by name alone."""
    modules = {}
    tests = {}
    for path, raw in starter.items():
        rel = PurePosixPath(path)
        if any(part in ("vendor","testdata","third_party") or part.startswith(("_","."))
               for part in rel.parts):
            continue
        if rel.name=="go.mod":
            match = re.search(r"(?m)^module\s+(\S+)",raw.decode())
            if match:
                modules[rel.parent] = match[1].strip('"')
        elif rel.name.endswith("_test.go"):
            tests[path] = raw.decode(errors="replace")
    required = set()
    for path, names in test_declarations(tests, race=race, cgo=cgo).items():
        package = PurePosixPath(path).parent
        root = next((m for m in (package,*package.parents) if m in modules),None)
        if root is None:
            continue
        prefix = "/".join([modules[root],*package.relative_to(root).parts])
        required.update(prefix+"/"+name for name in names)
    return sorted(name for name in required if cases.get(name)!="pass")
