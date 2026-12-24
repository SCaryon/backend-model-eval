"""Recompute the complete list locally. Never trust archived paths as input."""
from engine import ROOT, sha
from registry import POLICIES
from scoring import SCORING_FILES


def launcher(keys, labels):
    files = {"cli.py", "engine.py", "providers.py", "registry.py", "judging.py", "provenance.py",
             "scoring.py", "service_checks.py", "delivery.py", "ten.py", "ten_tasks.json", "scoreboard.py"}
    for key in keys:
        policy = POLICIES[key]
        if policy.adapter != "grade.py":
            files.add(policy.adapter)
        if policy.review:
            files.add(policy.review + ".py")
    files.update(SCORING_FILES)
    paths = set()
    if "split" in keys:
        paths.add("experiments/field-r2/verify_delivery.py")
    if any(label.startswith("opencode:") for label in labels):
        files.update(("opencode_meter.py", "opencode_runner.py", "install_opencode.py", "relay.go.txt"))
    if any(label.startswith(("codex:", "agy:")) for label in labels):
        files.add("client.mjs")
        paths.update(("experiments/repo-triage/sandbox.mjs", "v191/medium/flags.json", "v191/medium/plan.mjs"))
        paths.update("v191/runner/"+name+".mjs" for name in ("box","collect","contract","judge","metadata","plan"))
    if labels:
        paths.update("v191/runner/"+name+".mjs" for name in ("isolation","command-guard","tool-policy","lib"))
    paths.update("experiments/bench/"+name for name in files)
    return {p:sha((ROOT/p).read_bytes()) for p in sorted(paths)}


def verify_launcher(plan):
    labels = [job["label"] for job in plan["entries"]] if plan.get("origin",plan["mode"]) in ("run","plan") else []
    current = launcher(plan["tasks"], labels)
    previous = plan.get("launcher") or {}
    changed = sorted(k for k in current.keys() | previous.keys() if k not in current or current[k] != previous.get(k))
    if changed:
        raise ValueError("发题或评分程序摘要不一致，请使用原始版本 " + ", ".join(changed))
