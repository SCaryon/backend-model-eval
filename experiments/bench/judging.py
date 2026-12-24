"""One sealed submission, one native verdict, optional policy review."""
import importlib
import os
import subprocess
import sys

from engine import HERE, ROOT, docker_ready, read, write
from registry import POLICIES
from intake import InvalidDelivery, archive_files, check_layout, verify_receipt
from scoring import MAX_SCORE, score_detail, validate_report
from ten import inputs, frozen


def judge(key, dest, snapshot):
    policy = POLICIES[key]
    submission = dest / "submission"
    files = read(dest / "files.json")

    def verify():
        if inputs(key) != snapshot:
            raise ValueError("验收时工单或交付文件发生变化")

        return verify_receipt(dest, files, snapshot)

    receipt = verify()
    native = dest / "native.json"
    grade = dest / "grade.json"
    if native.exists() or grade.exists():
        raise FileExistsError("不得覆盖已有裁判结果")
    direct = policy.adapter == "grade.py"
    if direct:
        cwd = (ROOT / frozen(key)["archive"]).parent
        args = ["-I", cwd / policy.adapter, submission, "--docker", "--out", native]
        if policy.race:
            args.append("--race")
    else:
        cwd = ROOT
        args = [HERE / policy.adapter, key, dest]
    env = {k:v for k,v in os.environ.items() if k not in ("DASHSCOPE_API_KEY", "ARK_API_KEY", "ARK_AGENT_PLAN_API_KEY", "PYTHONOPTIMIZE")}
    task = frozen(key)
    original = archive_files(ROOT/task["archive"], task["starterSha256"])
    try:
        if policy.adapter != 'repository.py':
            check_layout(files, original)
    except InvalidDelivery as exc:
        write(native, dict(compliant=False, passed=False, points=0, maximum=policy.maximum,
                           audit={"violations":[str(exc)]}, checks={"protected":False}))
        (dest/"grade.log").write_text(str(exc)+"\n")
        exit_code = int(direct)
    else:
        with (dest / "grade.log").open("w") as log:
            proc = subprocess.run([sys.executable, "-B", *args], cwd=cwd, env=env,
                                  stdout=log, stderr=subprocess.STDOUT,
                                  timeout=1200 if policy.control else 2400)
            exit_code = proc.returncode
    if not native.is_file():
        raise RuntimeError("未收到原生裁判结果，请检查 grade.log")
    report = read(native)
    if (type(report.get("passed")) is not bool or not report.get("checks")
            or exit_code != (int(not report["passed"]) if direct else 0)):
        raise RuntimeError("裁判退出状态或报告无效")
    errors = [str(v).lower() for k,v in report.get("diagnostics", {}).items() if k.endswith("Stderr")]
    if any("docker:" in e or "error response from daemon" in e for e in errors):
        raise RuntimeError("Docker 运行异常")
    if direct and not report["passed"] and report["checks"].get("protected") is not False:
        docker_ready()
    if key == "csms-parking":
        report["points"] = sum(v for k,v in report["checks"].items() if k.startswith("Test"))
        report["maximum"] = policy.maximum
    verify()
    write(grade, report)
    reviewed = None
    if policy.review and not report["passed"]:
        reviewer = importlib.import_module(policy.review)
        reviewed = reviewer.review(dest, snapshot, key=key)
        if reviewed:
            reviewer.publish_review(dest, reviewed)
            report = read(grade)
            verify()
    validate_report(key,report)
    report["receipt"] = receipt
    detail = score_detail(key, report)
    report["score"] = detail["score"]
    report["rawScore"] = detail["rawScore"]
    report["deliveryPenalty"] = detail["deliveryPenalty"]
    report["baselineScore"] = detail["baselineScore"]
    report["maxScore"] = MAX_SCORE
    report["scoreBreakdown"] = detail["breakdown"]
    write(grade, report)
    points = report.get("level", report.get("tier", report.get("points")))
    if (type(points) is not int or not 0 <= points <= policy.maximum
            or report.get("maximum", policy.maximum) != policy.maximum):
        raise ValueError("裁判未返回有效分数")
    result = dict(status="AC" if report["passed"] else "FAIL",
                  score=detail["score"], rawScore=detail["rawScore"],
                  baselineScore=detail["baselineScore"], maxScore=MAX_SCORE,
                  deliveryPenalty=detail["deliveryPenalty"],
                  scoreBreakdown=detail["breakdown"], points=points,
                  failed=[k for k,v in report["checks"].items() if not v],
                  benchmark=report.get("benchmark"))
    if key == "move" and report["passed"]:
        result["testDetection"] = report["testDetection"]
    if reviewed:
        result["review"] = "test-only-imports"
    return result
