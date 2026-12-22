"""Reproduce the ten-task board's test-only-imports review on an intact submission."""
import importlib.util
import json
import re
from engine import file_tree, fingerprint, read, sha, task_dir, write

# Same test-only auditor used by the original leaderboard for jobs 01, 02 and 81.
AUDITOR_SHA = "e71e0a582f87f719d35b772ae3bdbaa8a2596beb04da205b810e2c9476bbf440"
TEST_IMPORTS = ("go/ast","go/parser","go/token","io/fs","path/filepath","reflect")


def eligible(audit):
    violations = audit.get("violations", [])
    used = set()
    for item in violations:
        match = re.fullmatch(r"banned_import:internal/[^:]+_test\.go:([^:]+)",item)
        if not match or match[1] not in TEST_IMPORTS:
            return []
        used.add(match[1])
    return sorted(used)


def elapsed(dest):
    attempt = dest / "attempt.json"
    return read(attempt)["elapsedMs"] if attempt.exists() else None


def review(dest, frozen):
    original=read(dest/"grade.json")
    used=eligible(original.get("audit",{}))
    if not used:
        return None
    files=read(dest/"files.json")
    src=dest/"submission"
    def verify():
        if fingerprint("ledger-audit")!=frozen or file_tree(src)!=files:
            raise ValueError("复核期间裁判或交付摘要不符")
    verify()
    spec=importlib.util.spec_from_file_location("ledger_grade",task_dir("ledger-audit")/"grade.py")
    grader=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(grader)
    raw=grader.inspect_workspace(src,read(grader.MANIFEST))
    if sorted(raw["violations"])!=sorted(original["audit"]["violations"]):
        raise ValueError("复核未能复现原始命中")
    rule='if isTest && (imp == "testing"'
    additions=''.join('imp == "'+x+'" || ' for x in TEST_IMPORTS)
    auditor=grader.AST_AUDITOR_GO.replace(rule,'if isTest && ('+additions+'imp == "testing"')
    if sha(auditor.encode())!=AUDITOR_SHA:
        raise ValueError("与十题榜的测试文件复核器不一致")
    grader.AST_AUDITOR_GO=auditor
    result=grader.grade(str(src),use_docker=True,race=True)
    verify()
    if any("docker:" in str(v).lower() or "error response from daemon" in str(v).lower()
           for k,v in result.get("diagnostics",{}).items() if k.endswith("Stderr")):
        raise RuntimeError("Docker 复核异常")
    proof=dict(testOnlyImports=used,originalAudit=original["audit"],allOriginalFiles=True,
               treeSha256=sha(json.dumps(files,sort_keys=True).encode()),auditorSha256=AUDITOR_SHA,
               elapsedMs=elapsed(dest))
    result["reviewEvidence"]=proof
    write(dest/"review-ledger.json",result)
    return result


def publish_review(dest, result):
    """Keep the first decision next to the verified, full original submission."""
    original = read(dest/"grade.json")
    proof = result["reviewEvidence"]
    if (original["audit"] != proof["originalAudit"] or proof["auditorSha256"] != AUDITOR_SHA
            or not eligible(original["audit"]) or proof["elapsedMs"] != elapsed(dest)
            or proof["treeSha256"] != sha(json.dumps(file_tree(dest/"submission"),sort_keys=True).encode())):
        raise ValueError("复核证据与原交付不符")
    if (dest/"grade-original.json").exists():
        raise FileExistsError("已完成复核")
    write(dest/"grade-original.json",original)
    write(dest/"grade.json",result)
    return dict(status="AC" if result["passed"] else "FAIL",points=result["tier"],
                failed=[k for k,ok in result["checks"].items() if not ok],
                benchmark=result.get("benchmark"),review="test-only-imports")
