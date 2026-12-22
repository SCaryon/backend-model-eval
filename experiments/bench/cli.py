"""Launch isolated model attempts, grade delivered code or replay a frozen batch."""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

sys.dont_write_bytecode = True
from engine import HERE, ROOT, TASKS, check_system, file_tree, fingerprint, judge, read, reference, sha, write
from scoreboard import render


def profile(text):
    provider, sep, model = text.partition(":")
    if provider not in {"agy", "codex"} or not sep or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", model):
        raise argparse.ArgumentTypeError("型号格式为 codex:型号 或 agy:型号")
    return text


def parse(argv):
    p = argparse.ArgumentParser(description="四题后端评测。只有 run 会调用模型。")
    commands = p.add_subparsers(dest="action", required=True)
    for cmd, help_text in [
        ("plan", "离线列出题目、型号及调用次数"), ("check", "检查版本、题包、Docker 和指定客户端登录态"),
        ("selftest", "运行题目自身的回归测试"), ("calibrate", "断网验收维护者参考实现"),
        ("run", "调用指定模型作答并验收"), ("grade", "验收一份已解压的工程"),
        ("replay", "用已封存的代码离线复验")]:
        sub = commands.add_parser(cmd, help=help_text)
        if cmd in ("grade", "replay"):
            if cmd == "grade":
                sub.add_argument("key", choices=TASKS)
            sub.add_argument("source", type=Path)
        else:
            sub.add_argument("--task", action="append", choices=TASKS, help="可重复，默认全部四题")
        if cmd in ("check", "plan", "run"):
            sub.add_argument("--model", type=profile, action="append", required=(cmd == "run"))
            sub.add_argument("--effort", default="medium", choices=("low","medium","high","xhigh"))
        if cmd in ("run", "plan"):
            sub.add_argument("-j", "--jobs", type=int, default=4, help="作答并发数，验收串行")
        if cmd not in ("check", "plan"):
            sub.add_argument("--out", type=Path, help="新的输出目录，默认放在 .local/bench-runs")
    args = p.parse_args(argv)
    if getattr(args,"jobs",1) <= 0:
        p.error("并发数必须为正")
    for field in ("task", "model"):
        values = getattr(args,field,None) or []
        if len(values) != len(set(values)):
            p.error("同一批次不重复指定工单或型号")
    for label in getattr(args, "model", None) or []:
        if label.startswith("agy:") and not label.endswith("-" + args.effort):
            p.error("agy 型号须包含与 --effort 相同的档位后缀")
    return args


def program(provider):
    config = ROOT / ".local/repair-140-tools.json"
    overrides = read(config) if config.is_file() else {}
    explicit = os.environ.get(provider.upper() + "_BIN")
    path = explicit or overrides.get(provider)
    if not explicit and (not path or not os.path.isfile(path)):
        path = shutil.which(provider) or (shutil.which("antigravity") if provider == "agy" else None)
    if not path or not os.path.isfile(path) or not os.access(path, os.X_OK):
        raise RuntimeError(f"找不到 {provider}，请配置 {provider.upper()}_BIN")
    return str(Path(path).absolute())


def client(op, config):
    cmd = ["node", str(HERE/"client.mjs"), op, json.dumps(config)]
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=70 if op=="check" else 2820)
    if p.returncode:
        raise RuntimeError(f"{config['provider']} {op} 未完成 " + p.stderr[-750:])
    if op == "check":
        return json.loads(p.stdout)


def new_output(args):
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    output = (args.out or ROOT/".local/bench-runs"/(stamp+"-"+args.action)).resolve()
    if hasattr(args, "source"):
        source = args.source.resolve()
        if not source.is_dir() or source == output or source in output.parents:
            raise ValueError("需要现有工程目录，输出目录必须在工程之外")
    output.mkdir(parents=True, mode=0o700, exist_ok=False)
    return output


def make_plan(args):
    mode = args.action
    if mode == "replay":
        old = read(args.source/"plan.json")
        keys = list(old["tasks"])
        if not keys or any(k not in TASKS for k in keys):
            raise ValueError("归档题目不受支持")
        if old["tasks"] != {k:fingerprint(k) for k in keys}:
            raise ValueError("当前题包或裁判与首次运行不一致，请用原始版本复验")
        jobs = old["entries"]
        ids = set()
        for job in jobs:
            if not re.fullmatch("job-[0-9]+",job["id"]) or job["id"] in ids or job["key"] not in keys:
                raise ValueError("归档任务清单无效")
            ids.add(job["id"])
        return {**old, "mode":"replay", "origin":old.get("origin",old["mode"]), "calls":0}
    keys = [args.key] if mode=="grade" else (args.task or list(TASKS))
    models = getattr(args,"model",None) or []
    audience = models or ["参考实现" if mode=="calibrate" else "本地交付"]
    entries = []
    for key in keys:
        for label in audience:
            entries.append(dict(id=f"job-{len(entries)+1:02d}", key=key, label=label))
    runner = ["experiments/bench/client.mjs","experiments/repo-triage/sandbox.mjs",
              "v191/medium/flags.json","v191/medium/plan.mjs","v191/runner/isolation.mjs",
              "v191/runner/metadata.mjs","v191/runner/lib.mjs"]
    return {"mode":mode,"tasks":{k:fingerprint(k) for k in keys},"entries":entries,
            "calls":len(keys)*len(models) if mode in ("plan","run") else 0,
            "effort":getattr(args,"effort",None),"minutes":45,"attempts":1,
            "launcher":{f:sha((ROOT/f).read_bytes()) for f in runner},
            "jobs":min(getattr(args,"jobs",1),len(entries))}


def prepare(args, plan, job, dest, clients):
    key = job["key"]
    sub = dest/"submission"
    if args.action == "run":
        provider, model = job["label"].split(":",1)
        if any(sha((ROOT/p).read_bytes())!=h for p,h in plan["launcher"].items()):
            raise RuntimeError("发题程序已变更")
        client("run", {**clients[provider],"key":key,"model":model,
                       "starter":plan["tasks"][key]["starter.zip"],
                       "effort":plan["effort"],"out":str(dest)})
        meta = read(dest/"attempt.json")
        if not meta["usable"]:
            cause = meta["alerts"] + meta["failures"] + meta["reroutes"]
            if meta.get("invalidLines"):
                cause.append("invalid-event")
            if meta.get("timeout"):
                cause.append("timeout")
            raise RuntimeError("客户端无效 " + (", ".join(cause) or meta["identity"]))
        return {"ms":meta["elapsedMs"],"identity":meta["identity"]}
    if args.action == "calibrate":
        reference(key,sub)
    else:
        source = args.source.resolve()
        if args.action == "replay":
            original = source/job["id"]
            if (original/"attempt.json").exists() and not read(original/"attempt.json")["usable"]:
                raise RuntimeError("原客户端无效，未计入复验")
            source = original/"submission"
            if file_tree(source) != read(original/"files.json"):
                raise ValueError("原交付摘要不符")
        initial = file_tree(source)
        shutil.copytree(source,sub,symlinks=True,ignore=shutil.ignore_patterns(".git"))
        if file_tree(sub)!=initial:
            raise ValueError("复制后提交内容不一致")
    write(dest/"files.json",file_tree(sub))
    return {}


def batch(args, plan, clients):
    out = new_output(args)
    print("结果目录", out, flush=True)
    write(out/"plan.json",plan)
    rows = [{**j,"status":"WAIT"} for j in plan["entries"]]
    def update(row, **values):
        row.update(values)
        write(out/row["id"]/"status.json",row)
        render(out,plan,rows)
        print(row["label"],row["key"],row["status"],row.get("points",""),row.get("error",""),flush=True)
    def grade_one(job):
        dest = out/job["id"]
        result = judge(job["key"],dest,plan["tasks"][job["key"]])
        if args.action=="replay":
            old = read(args.source/job["id"]/"grade.json")
            new = read(dest/"grade.json")
            result["matches"] = all(old.get(k)==new.get(k) for k in ("passed","level","tier","checks"))
        return result
    with ThreadPoolExecutor(plan["jobs"] if args.action=="run" else 1) as dev, ThreadPoolExecutor(1) as scoring:
        todo={}
        for row in rows:
            dest=out/row["id"]
            dest.mkdir()
            todo[dev.submit(prepare,args,plan,dict(row),dest,clients)] = (row,False)
        render(out,plan,rows)
        while todo:
            done=next(as_completed(todo))
            row,scored=todo.pop(done)
            try:
                values=done.result()
                if scored:
                    update(row,**values)
                else:
                    update(row,status="JUDGE",**values)
                    todo[scoring.submit(grade_one,dict(row))]=(row,True)
            except Exception as e:
                update(row,status="INVALID",error=str(e)[:800])
    render(out,plan,rows,finished=True)
    if any(r["status"]=="INVALID" or r.get("matches") is False for r in rows):
        return 2
    return int(any(r["status"]!="AC" for r in rows))


def main(argv=None):
    args=parse(argv)
    plan=make_plan(args)
    if args.action=="plan":
        print(json.dumps(plan,indent=2,ensure_ascii=False))
        return 0
    if args.action=="selftest":
        out=new_output(args)
        print("自检记录",out,flush=True)
        errors=[]
        for key in plan["tasks"]:
            with (out/(key+".log")).open("w") as stream:
                p=subprocess.run([sys.executable,"-B","-m","unittest","-v",f"experiments/{key}/test_harness.py"],
                                 stdout=stream, stderr=subprocess.STDOUT, cwd=ROOT)
            print(key,"FAIL" if p.returncode else "OK",flush=True)
            if p.returncode:errors.append(key)
        return int(bool(errors))
    plan["system"]=check_system()
    clients={}
    for name in getattr(args,"model",None) or []:
        provider=name.split(":",1)[0]
        if provider in clients:continue
        config={"provider":provider,"executable":program(provider)}
        verified=client("check",config)
        clients[provider]={**config,"binary":verified["binary"]}
        plan.setdefault("clients",{})[provider]=verified
    if args.action=="check":
        print(json.dumps({"tasks":list(plan["tasks"]),"system":plan["system"],"clients":plan.get("clients",{})},indent=2))
        return 0
    print("本批模型调用次数",plan["calls"],flush=True)
    return batch(args,plan,clients)


if __name__=="__main__":
    try:
        sys.exit(main())
    except (OSError,ValueError,RuntimeError,KeyError,subprocess.SubprocessError) as exc:
        print("运行未完成",exc,file=sys.stderr)
        sys.exit(2)
