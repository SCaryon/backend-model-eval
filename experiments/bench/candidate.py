"""Offline Go application adapter. A task supplies only its business callback."""
import importlib
import subprocess
import sys
import tempfile
from pathlib import Path

from engine import ROOT, sha, write
from go_checks import check_history, build_binary, go_run, parse_self_test_log, test_command
from intake import InvalidDelivery, archive_files, stage
from registry import CANDIDATES
from ten import frozen


def prepare_source(key, submitted, dest):
    task = frozen(key)
    spec = CANDIDATES[key]
    original = archive_files(ROOT/task["archive"], task["starterSha256"])
    stage(submitted, dest, original, editable=tuple(spec["editable"]),
          ignored=spec.get("ignore", ()), omit=spec.get("omit", ()))


def evaluate(key, directory):
    spec = CANDIDATES[key]
    checks = {}
    report = dict(passed=False, points=0, maximum=len(spec["groups"]), checks=checks,
                  audit={"violations":[]}, groups={})
    with tempfile.TemporaryDirectory(prefix="bench-pilot-") as temp:
        src, exe = Path(temp)/"source", Path(temp)/"program"
        try:
            prepare_source(key, directory/"submission", src)
        except InvalidDelivery as exc:
            checks["protected"] = False
            report["audit"]["violations"].append(str(exc))
            return report
        checks["protected"] = True
        vendor = (src/"vendor").is_dir()
        try:
            build_binary(src, spec["entry"], exe, vendor=vendor)
        except (subprocess.CalledProcessError, ValueError):
            checks["compile"] = False
            report["diagnostics"] = {"compile": "全模块构建或入口编译失败"}
            return report
        report["built_sha256"] = sha(exe.read_bytes())
        code, out, _ = go_run(src, test_command(vendor, seconds=60))
        proof = parse_self_test_log(out)
        check_history(proof, ROOT/frozen(key)["archive"])
        report["selfTests"] = proof
        checks["compile"] = not proof["buildFailed"]
        checks["self"] = code == 0 and proof["hasExecutedTests"] and not proof["failedTests"] and not proof["missingRegressions"]
        report["go_test"] = checks["self"]
        if not checks["compile"]:
            return report
        # Never import any Python module from the delivery. The business callback
        # is trusted, frozen beside the candidate spec and only gets a binary path.
        sys.path.insert(0, str(ROOT/"experiments"/key/"judge"))
        groups = importlib.import_module("business").verify(exe)
        if set(groups) != set(spec["groups"]) or any(type(g.get("ok")) is not bool for g in groups.values()):
            raise RuntimeError("业务验收缺项或类型错误")
        report["groups"] = groups
        checks.update({"business."+k: g["ok"] for k, g in groups.items()})
        report["points"] = sum(g["ok"] for g in groups.values())
        report["passed"] = all(checks.values())
        return report


if __name__ == "__main__":
    task_key, folder = sys.argv[1:]
    write(Path(folder)/"native.json", evaluate(task_key, Path(folder)))
