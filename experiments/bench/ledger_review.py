"""Narrow test-import review for the two pure-Go tasks. Never edit a submission."""
import importlib.util
import json
import re

from engine import file_tree, fingerprint, read, sha, task_dir, write

# Pin the complete reviewer, including everything it inherits from the native grader.
TEST_IMPORTS = ("go/ast", "go/parser", "go/token", "io/fs", "path/filepath", "reflect", "regexp", "regexp/syntax")
AUDITORS = {
    ("ledger-audit", False): "d97efca9636193e911693ad7410c4145d9c934574ba1b5698a11efdc597fa7b7",
    ("ledger-audit", True): "c34b66c11d094528b961358e2d9c64d13455b7c358504f11a269f66251911b4e",
    ("raft-kv", False): "ca9baf73d4d7ea2736dcf77c2dd5e56e8f56a5fcf1d6820070710851649d69ed",
    ("raft-kv", True): "d58d8eb2711eced55fbf34bf1fa93f2bf5a6d6cbeb59f1a354263f917a32f2e0",
}

# Only tests can inspect local files and check a named performance switch.
# A selector by itself (e.g. saving os.Getenv for later) is never authorized.
READ_ONLY_OS = r'''
func performanceFlag(call *ast.CallExpr) bool {
    if len(call.Args) != 1 || call.Ellipsis.IsValid() { return false }
    lit, ok := call.Args[0].(*ast.BasicLit)
    if !ok || lit.Kind != token.STRING { return false }
    name, err := strconv.Unquote(lit.Value)
    if err != nil || name == "" || name[0] < 'A' || name[0] > 'Z' { return false }
    for _, c := range name {
        if !(c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '_') { return false }
    }
    switch name[strings.LastIndexByte(name, '_')+1:] {
    case "PERF", "PERFORMANCE", "BENCH", "BENCHMARK", "BENCHMARKS":
        return true
    }
    return false
}

func readsOnly(f *ast.File, imp *ast.ImportSpec) bool {
    name := "os"
    if imp.Name != nil {
        name = imp.Name.Name
        if name == "." || name == "_" { return false }
    }
    flags := make(map[*ast.SelectorExpr]bool)
    ok := true
    ast.Inspect(f, func(n ast.Node) bool {
        if call, match := n.(*ast.CallExpr); match {
            if sel, direct := call.Fun.(*ast.SelectorExpr); direct &&
                    (sel.Sel.Name == "Getenv" || sel.Sel.Name == "LookupEnv") {
                flags[sel] = performanceFlag(call)
            }
        }
        sel, match := n.(*ast.SelectorExpr)
        if !match { return true }
        id, match := sel.X.(*ast.Ident)
        if match && id.Obj == nil && id.Name == name {
            switch sel.Sel.Name {
            case "Open", "DirFS", "ReadFile", "ReadDir", "Stat", "Lstat", "IsNotExist", "ErrNotExist", "FileInfo", "DirEntry":
            case "Getenv", "LookupEnv":
                ok = ok && flags[sel]
            default:
                ok = false
            }
        }
        return true
    })
    return ok
}
'''


def eligible(audit):
    used = set()
    for item in audit.get("violations", []):
        match = re.fullmatch(r"banned_import:internal/[^:]+_test\.go:([^:]+)", item)
        if not match or match[1] not in (*TEST_IMPORTS, "os"):
            return []
        used.add(match[1])
    return sorted(used)


def elapsed(dest):
    attempt = dest / "attempt.json"
    return read(attempt)["elapsedMs"] if attempt.exists() else None


def test_auditor(source, allow_read):
    rule = 'if isTest && (imp == "testing"'
    additions = ''.join('imp == "' + pkg + '" || ' for pkg in TEST_IMPORTS)
    source = source.replace(rule, 'if isTest && (' + additions + 'imp == "testing"')
    if allow_read:
        source = source.replace(
            'if !isAllowedImport(pkgPath, isTest) {',
            'if !isAllowedImport(pkgPath, isTest) && !(isTest && pkgPath == "os" && readsOnly(f, imp)) {',
        ) + READ_ONLY_OS
    return source


def review(dest, frozen, *, key="ledger-audit"):
    original = read(dest/"grade.json")
    used = eligible(original.get("audit", {}))
    if not used:
        return None
    files = read(dest/"files.json")
    src = dest/"submission"

    def verify():
        if fingerprint(key) != frozen or file_tree(src) != files:
            raise ValueError("复核期间裁判或交付摘要不符")

    verify()
    spec = importlib.util.spec_from_file_location("review_grader", task_dir(key)/"grade.py")
    grader = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(grader)
    raw = grader.inspect_workspace(src, read(grader.MANIFEST))
    if sorted(raw["violations"]) != sorted(original["audit"]["violations"]):
        raise ValueError("复核未能复现原始命中")
    allow_read = "os" in used
    auditor = test_auditor(grader.AST_AUDITOR_GO, allow_read)
    digest = sha(auditor.encode())
    if digest != AUDITORS[key, allow_read]:
        raise ValueError("与十题榜的测试文件复核器不一致")
    grader.AST_AUDITOR_GO = auditor
    result = grader.grade(str(src), use_docker=True, race=True)
    verify()
    if not result["compliant"]:
        return None
    if any("docker:" in str(v).lower() or "error response from daemon" in str(v).lower()
           for k, v in result.get("diagnostics", {}).items() if k.endswith("Stderr")):
        raise RuntimeError("Docker 复核异常")
    proof = dict(testOnlyImports=used, originalAudit=original["audit"], allOriginalFiles=True,
                 treeSha256=sha(json.dumps(files, sort_keys=True).encode()), auditorSha256=digest,
                 elapsedMs=elapsed(dest))
    if key != "ledger-audit":
        proof["task"] = key
    result["reviewEvidence"] = proof
    write(dest/("review-ledger.json" if key == "ledger-audit" else "review-raft.json"), result)
    return result


def publish_review(dest, result):
    """Keep the first decision next to the verified, full original submission."""
    original = read(dest/"grade.json")
    proof = result["reviewEvidence"]
    key = proof.get("task", "ledger-audit")
    used = eligible(original["audit"])
    if (not used or used != proof["testOnlyImports"] or not proof["allOriginalFiles"]
            or original["audit"] != proof["originalAudit"] or not result["compliant"]
            or proof["auditorSha256"] != AUDITORS[key, "os" in used]
            or proof["elapsedMs"] != elapsed(dest)
            or proof["treeSha256"] != sha(json.dumps(file_tree(dest/"submission"), sort_keys=True).encode())):
        raise ValueError("复核证据与原交付不符")
    if (dest/"grade-original.json").exists():
        raise FileExistsError("已完成复核")
    write(dest/"grade-original.json", original)
    write(dest/"grade.json", result)
    return dict(status="AC" if result["passed"] else "FAIL", points=result.get("tier",result.get("level")),
                failed=[k for k,ok in result["checks"].items() if not ok],
                benchmark=result.get("benchmark"), review="test-only-imports")
