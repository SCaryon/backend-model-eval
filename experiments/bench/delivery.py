"""Evidence of incremental tests and notes for the three archived Go tasks."""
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
    "go/parser"
    "go/token"
    "os"
    "strings"
)

func main() {
    var files map[string]string
    if err := json.NewDecoder(os.Stdin).Decode(&files); err != nil { panic(err) }
    names := make(map[string][]string)
    for path, source := range files {
        f, err := parser.ParseFile(token.NewFileSet(), path, source, parser.SkipObjectResolution)
        if err != nil { continue }
        for _, decl := range f.Decls {
            fn, ok := decl.(*ast.FuncDecl)
            if !ok || fn.Recv != nil || fn.Body == nil || len(fn.Body.List) == 0 ||
                !strings.HasPrefix(fn.Name.Name, "Test") { continue }
            names[path] = append(names[path], fn.Name.Name)
        }
    }
    if err := json.NewEncoder(os.Stdout).Encode(names); err != nil { panic(err) }
}
'''


def test_declarations(files):
    if not files:
        return {}
    go = os.environ.get("GO_BIN") or shutil.which("go")
    if not go:
        raise RuntimeError("Go parser unavailable")
    env = {k: os.environ[k] for k in ("PATH", "HOME", "TMPDIR", "GOCACHE") if k in os.environ}
    env.update(GOWORK="off", GOPROXY="off", GOSUMDB="off", GOTOOLCHAIN="local", GOENV="off", CGO_ENABLED="0")
    with tempfile.TemporaryDirectory() as tmp:
        helper = Path(tmp) / "declarations.go"
        helper.write_text(TEST_DECLARATIONS)
        return json.loads(subprocess.check_output(
            [go, "run", helper], cwd=tmp, env=env, input=json.dumps(files).encode(), timeout=90))


def new_passed_tests(src, starter, cases):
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
    declarations = test_declarations(tests)
    known = {packages[path]+"/"+name for path in declarations if path in starter
             for name in declarations[path]}
    parents = {name[:pos] for name in cases for pos, ch in enumerate(name) if ch == "/"}
    passed = {name for name, status in cases.items() if status == "pass" and name not in parents}
    def executed(name):
        return cases.get(name) == "pass" and (name in passed or
                any(leaf.startswith(name + "/") for leaf in passed))
    return sorted({packages[path]+"/"+name for path in declarations if path not in starter
                   for name in declarations[path] if executed(packages[path]+"/"+name)} - known)


def text_body(data):
    try:
        return b"\0" not in data and bool(data.decode("utf-8-sig").strip())
    except UnicodeError:
        return False


def evidence(key, src, starter, cases, appended):
    passed = new_passed_tests(src, starter, cases)
    notes = list(appended) if key != "B" else []
    for f in src.rglob("*.md"):
        path = f.relative_to(src)
        if key == "B" and path.as_posix() != "DIAGNOSIS.md":
            continue
        if (path.as_posix() in starter or not f.is_file() or
                any(part in ("vendor", "third_party", "testdata") or part.startswith(".")
                    for part in path.parts)):
            continue
        if text_body(f.read_bytes()):
            notes.append(path.as_posix())
    return {"passedNewTests": passed, "notes": sorted(notes)}


def forbidden_legacy_additions(submission, starter):
    """Legacy B permits internal Go sources, cmd tests, docs and textual test data."""
    denied = []
    for name in submission.keys() - starter.keys():
        p = PurePosixPath(name)
        if "testdata" in p.parts and not name.startswith("vendor/"):
            if p.suffix.lower() in {"", ".txt", ".csv", ".tsv", ".json", ".jsonl", ".ndjson",
                                    ".xml", ".yaml", ".yml", ".golden", ".log", ".md"}:
                try:
                    submission[name].decode("utf-8")
                    if b"\0" not in submission[name]:
                        continue
                except UnicodeError:
                    pass
        elif name.startswith("internal/") and name.endswith(".go"):
            continue
        elif name.startswith("cmd/") and name.endswith("_test.go"):
            continue
        elif name.endswith(".md") and not name.startswith("vendor/"):
            try:
                if b"\0" not in submission[name]:
                    submission[name].decode("utf-8")
                    continue
            except UnicodeError:
                pass
        denied.append(name)
    return sorted(denied)
