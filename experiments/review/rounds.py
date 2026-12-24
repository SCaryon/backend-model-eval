"""Prepare unbiased review copies and check evidence. Never launches a model."""
import argparse
import json
import os
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/"experiments/bench"))
from engine import file_tree, files_digest, read, sha, write
from intake import archive_files, format_check
from registry import CANDIDATES, POLICIES
from ten import frozen, SCORE_SHA
import handout

BASE = ROOT/".local/task-review"
# Opt in only files needed to interpret a score. Do not send local evidence,
# previous submissions, controls or historical review notes.
JUDGE = {"accept.py","grade.py","driver.py","isolate.py","verify_delivery.py","judge.py",
         "checks.py","business.py","upstream.py","live.py","lab.py","prepare.py",
         "build.py","dev.py","service.py","http_check.py","repository.py","oracle_test.go.txt","move_detection.py","candidate.json"}
FIELDS = ("blind","build","grading")


def material(key, *, final=False):
    task = frozen(key)
    zipfile = ROOT/task["archive"]
    files = archive_files(zipfile,task["starterSha256"])
    if key in CANDIDATES:
        spec = CANDIDATES[key]
        # A legacy prototype may still be inspected, but cannot be signed off
        # as a repository-only handout without an independent source baseline.
        if final or "handout" in spec:
            handout.verify(files, spec.get("handout"), POLICIES[key].suffix)
        if final and spec.get("editable"):
            raise ValueError("新题不能按允许修改的目录限制解法")
    fmt=None
    if CANDIDATES.get(key,{}).get("repository"):
        from repository import runtime
        fmt=runtime(CANDIDATES[key])/"toolkit/mac/bin/gofmt"
    format_check(zipfile,task["starterSha256"],gofmt=fmt)
    data = {"starter/"+name:body for name,body in files.items()}
    data["prompt.txt"] = handout.full_prompt(key, files["TASK.md"], task.get("promptHash"))
    names = {n for n in task["judges"] if Path(n).name in JUDGE}
    shared = {"intake.py","go_checks.py","delivery.py","judging.py","scoring.py","wire.py"}
    if CANDIDATES.get(key,{}).get("repository"):
        shared.update(("cli.py","client.mjs","providers.py","provenance.py","ten.py","registry.py","engine.py"))
        names.add("experiments/repo-triage/sandbox.mjs")
    adapter = POLICIES[key].adapter
    if adapter!="grade.py":
        shared.add(adapter)
    names.update("experiments/bench/"+name for name in shared)
    for name in sorted(names):
        path = ROOT/name
        if path.is_symlink() or not path.resolve().is_relative_to(ROOT):
            raise ValueError("非工程材料")
        data["judge/"+name] = path.read_bytes()
    if any(Path(n).name in {"AGENTS.md",".env","auth.json"} or ".git" in Path(n).parts for n in data):
        raise ValueError("材料中含不应进入盲审的文件")
    files={k:sha(v) for k,v in data.items()}
    version=sha(json.dumps([key,task,SCORE_SHA,files_digest(files)],sort_keys=True).encode())
    return data,dict(version=version,files=files)


def prepare(key):
    data,manifest=material(key)
    parent=BASE/key
    parent.mkdir(parents=True,exist_ok=True,mode=0o700)
    count=max([int(p.name) for p in parent.iterdir() if p.name.isdigit()]+[0])
    folder=parent/f"{count+1:03}"
    folder.mkdir(mode=0o700)
    for name,body in data.items():
        dest=folder/"input"/name
        dest.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
        dest.write_bytes(body)
        dest.chmod(0o400)
    write(folder/"manifest.json",manifest)
    return folder


def verify_round(folder,sessions):
    manifest=read(folder/"manifest.json")
    if file_tree(folder/"input")!=manifest["files"]:
        raise ValueError("送审材料发生变化")
    for name in (*FIELDS,"agy"):
        if not (folder/(name+".md")).read_text().strip():
            raise ValueError("缺少评审原文 "+name)
    agy=read(folder/"agy.json")
    decision=read(folder/"decision.json")
    required={"prompt.txt","starter/TASK.md"}
    required.add(next((n for n in manifest["files"] if n.endswith("/judge/business.py")),
                      "judge/experiments/bench/scoring.py"))
    if not required.issubset(agy.get("read",[])):
        raise ValueError("盲审未读取实际提示、工单与裁判")
    if agy.get("model","").split("-")[-1] not in ("high","xhigh"):
        raise ValueError("未使用高思考强度进行复审")
    if (agy.get("status")!="SUCCESS" or agy.get("emptyHistory") is not True
            or agy.get("unchanged") is not True or agy.get("alerts")!=[]
            or agy.get("version")!=manifest["version"] or decision.get("version")!=manifest["version"]
            or agy.get("reportSha256")!=sha((folder/"agy.md").read_bytes())):
        raise ValueError("评审记录无法绑定本轮材料")
    for identifier in [agy["session"],*(decision["sessions"][n] for n in FIELDS)]:
        if not isinstance(identifier,str) or not identifier.strip() or identifier in sessions:
            raise ValueError("会话缺失或重复")
        sessions.add(identifier)
    if (not all(isinstance(decision[k],list) for k in ("open","changes","regressions"))
            or type(decision.get("passed")) is not bool or not decision["regressions"]):
        raise ValueError("缺少核验记录")
    return decision


def check(key):
    folders=sorted((d for d in (BASE/key).glob("*") if d.is_dir() and d.name.isdecimal()),key=lambda d:int(d.name))
    sessions=set()
    rounds=[verify_round(folder,sessions) for folder in folders]
    if len(rounds)<3:
        raise ValueError("完整评审不足三轮")
    last=rounds[-1]
    if last["version"]!=material(key, final=True)[1]["version"] or last["open"] or last["passed"] is not True:
        raise ValueError("当前版本仍有待复审项")
    return len(rounds)


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("action",choices=("prepare","check"))
    parser.add_argument("key",choices=POLICIES)
    args=parser.parse_args()
    os.umask(0o077)
    try:
        if args.action=="prepare":
            print("请先检查送审文件清单",prepare(args.key)/"manifest.json")
        else:
            print("已核对完整记录，轮数",check(args.key))
    except (ValueError,OSError,KeyError,RuntimeError) as exc:
        parser.exit(1,"待复审 "+str(exc)+"\n")
