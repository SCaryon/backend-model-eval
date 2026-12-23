"""Narrow test-import review for the two pure-Go tasks. Never edit a submission."""
import importlib.util
import json
import re

from engine import file_tree, fingerprint, read, sha, task_dir, write

# Pin the complete reviewer, including everything it inherits from the native grader.
TEST_IMPORTS = ("go/ast", "go/parser", "go/token", "io/fs", "path/filepath", "reflect")
AUDITORS = {
    ("ledger-audit", False): "e71e0a582f87f719d35b772ae3bdbaa8a2596beb04da205b810e2c9476bbf440",
    ("ledger-audit", True): "ee60c4e34772f17ee4d1c32d3f296f65377f2bbd08af2baea3a1f61c84b8047f",
    ("raft-kv", False): "4689622dc29430ab0fea29b220e1f07e97df9ec1c57ace5777f2bfa6d24df9ed",
    ("raft-kv", True): "7638367cedca96be3a546ae8edcaf8138b61e6c189c6309babaa826346dfea7e",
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
        if match && id.Name == name {
            switch sel.Sel.Name {
            case "ReadFile", "ReadDir", "Stat", "Lstat", "IsNotExist", "FileInfo", "DirEntry":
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
