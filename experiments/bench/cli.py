"""Launch isolated model attempts, grade delivered code or replay a frozen batch."""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed, TimeoutError as PoolTimeout
from contextlib import ExitStack
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import re
import shutil
import subprocess
import sys

sys.dont_write_bytecode = True
from engine import ROOT, check_system, file_tree, files_digest, read, reference, sha, write
from scoreboard import render
import ten
from ten import inputs as fingerprint
from registry import CONTROLS
from providers import PROVIDERS
from provenance import launcher, verify_launcher
from judging import judge
from opencode_meter import AGENT_PLAN, FRONTIER, profile as oc_profile


def profile(text):
    provider, sep, model = text.partition(":")
    if provider == "opencode":
        try:
            oc_profile(text,None,None)
        except ValueError as e:
            raise argparse.ArgumentTypeError(str(e)+"。可选 "+"、".join(FRONTIER)) from e
        return text
    if provider not in PROVIDERS or not sep or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", model):
        raise argparse.ArgumentTypeError("型号格式为 codex:型号、agy:型号 或 opencode:渠道/型号")
    return text


def parse(argv):
    p = argparse.ArgumentParser(description="后端评测。只有 run 会调用模型。")
    commands = p.add_subparsers(dest="action", required=True)
    for cmd, help_text in [
        ("plan", "离线列出题目、型号及调用次数"), ("check", "检查版本、题包、Docker 和指定客户端登录态"),
        ("selftest", "运行题目自身的回归测试"), ("calibrate", "断网验收维护者参考实现"),
        ("run", "调用指定模型作答并验收"), ("grade", "验收一份已解压的工程"),
        ("replay", "用已封存的代码离线复验")]:
        sub = commands.add_parser(cmd, help=help_text)
        if cmd in ("grade", "replay"):
            if cmd == "grade":
                sub.add_argument("key", choices=ten.ALL)
            sub.add_argument("source", type=Path)
        else:
            sub.add_argument("--task", action="append", choices=ten.ALL if cmd in ("check","plan","run") else CONTROLS, help="可重复，默认选取基础四题")
        if cmd in ("check", "plan", "run"):
            sub.add_argument("--suite", choices=("four","ten"), default="four", help="十题使用 ten")
            sub.add_argument("--max-requests",type=int,help="可选，OpenCode 每题最多模型请求数")
            sub.add_argument("--budget-cny",type=float,help="可选，OpenCode 每题人民币估算上限")
            sub.add_argument("--prices",nargs=3,type=float,metavar=("INPUT","CACHE","OUTPUT"),help="单型号每百万 Token 人民币价格")
            sub.add_argument("--model", type=profile, action="append", required=(cmd == "run"),
                             help="可重复，OpenCode 可用 型号@档位 显式选择已登记的思考强度")
            sub.add_argument("--effort", default="medium", choices=("low","medium","high","xhigh"))
        if cmd in ("run", "plan"):
            sub.add_argument("--board", action="store_true", help="接入十题实时榜，按实际交付计分")
            sub.add_argument("-j", "--jobs", type=int, help="作答并发数，验收串行")
        if cmd not in ("check", "plan"):
            sub.add_argument("--out", type=Path, help="新的输出目录，默认放在 .local/bench-runs")
    args = p.parse_args(argv)
    models = getattr(args,"model",None) or []
    oc_models = [m for m in models if m.startswith("opencode:")]
    if hasattr(args,"jobs") and args.jobs is None:
        args.jobs = 1 if oc_models else 4
    if getattr(args,"board",False) and not models:
        p.error("--board 需要明确指定参评型号")
    if oc_models:
        if args.prices and (len(oc_models)!=1 or any(not math.isfinite(x) or x<=0 for x in args.prices)):
            p.error("自定义价格需单一型号和三个正数")
        if ((args.budget_cny is not None and (not math.isfinite(args.budget_cny) or args.budget_cny<=0))
                or (args.max_requests is not None and args.max_requests<=0)):
            p.error("请指定正数预算和请求上限")
        if getattr(args,"jobs",1)>9:
            p.error("OpenCode 批次最多九路并发")
        args.oc_specs = {}
        try:
            for label in oc_models:
                spec=oc_profile(label,args.max_requests,args.budget_cny,args.prices)
                args.oc_specs[label.partition("@")[0]] = spec
                if not spec["prices"] and spec["channel"]!=AGENT_PLAN and args.action=="run":
                    p.error("该型号没有内置价格，请用 --prices 指定输入、缓存、输出单价")
        except ValueError as exc:
            p.error(str(exc))
        # Keep the effort in the receipt. The board appends it once to the label.
        args.model = [m.partition("@")[0] for m in models]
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


def new_output(args):
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    output = (args.out or ROOT/".local/bench-runs"/(stamp+"-"+args.action)).resolve()
    if hasattr(args, "source"):
        source = args.source.resolve()
        if not source.is_dir() or source == output or source in output.parents:
            raise ValueError("需要现有工程目录，输出目录必须在工程之外")
    output.mkdir(parents=True, mode=0o700, exist_ok=False)
    return output


def base_plan(args):
    mode = args.action
    if mode == "replay":
        old = read(args.source/"plan.json")
        keys = list(old["tasks"])
        if not keys or any(k not in ten.ALL for k in keys):
            raise ValueError("归档题目不受支持")
        if old.get("bankSha256") != ten.BANK_SHA:
            raise ValueError("这份归档不属于当前正式题库")
        if old.get("scoringSha256") and old.get("scoringSha256") != ten.SCORE_SHA:
            raise ValueError("这份归档不属于当前评分规则版本")
        if old["tasks"] != {k:fingerprint(k) for k in keys}:
            raise ValueError("归档的题包或裁判与当前题库不一致")
        verify_launcher(old)
        jobs = old["entries"]
        ids = set()
        for job in jobs:
            if not re.fullmatch("job-[0-9]+",job["id"]) or job["id"] in ids or job["key"] not in keys:
                raise ValueError("归档任务清单无效")
            ids.add(job["id"])
        return {**old, "mode":"replay", "origin":old.get("origin",old["mode"]), "calls":0}
    default = ten.ALL if getattr(args,"suite",None)=="ten" else CONTROLS
    keys = [args.key] if mode=="grade" else (args.task or list(default))
    models = getattr(args,"model",None) or []
    audience = models or ["参考实现" if mode=="calibrate" else "本地交付"]
    entries = []
    for key in keys:
        for label in audience:
            entries.append(dict(id=f"job-{len(entries)+1:02d}", key=key, label=label))
    return {"mode":mode,"bankSha256":ten.BANK_SHA,"scoringSha256":ten.SCORE_SHA,"tasks":{k:fingerprint(k) for k in keys},"entries":entries,
            "calls":len(keys)*len(models) if mode in ("plan","run") else 0,
            "effort":getattr(args,"effort",None),"minutes":45,"attempts":1,
            "launcher":launcher(keys, models),
            "jobs":min(getattr(args,"jobs",1),len(entries))}


def make_plan(args):
    plan=base_plan(args)
    models=getattr(args,"model",None) or []
    if getattr(args,"board",False):
        plan["board"]=True
    for label in models:
        PROVIDERS[label.split(":",1)[0]].configure(plan,args,label)
    if "opencode" in plan and args.action!="replay":
        count=len(plan["opencode"])*len(plan["tasks"])
        plan["openCodeMaxRequests"]=count*args.max_requests if args.max_requests else None
        plan["openCodeBudgetCny"]=count*args.budget_cny if args.budget_cny else None
        if len(models)==len(plan["opencode"]):
            plan["effort"]=" / ".join(dict.fromkeys(spec["variant"] for spec in plan["opencode"].values()))
    return plan


def timing_info(meta):
    values={"ms":meta["elapsedMs"],"identity":meta["identity"]}
    for k in ("run", "filesHash"):
        if meta.get(k):
            values[k] = meta[k]
    if meta.get("provider")=="opencode":
        values.update({k:meta[k] for k in ("variant","usage","estimatedCny","requests","observedModels")})
    return values


def prepare(args, plan, job, dest, clients):
    key = job["key"]
    sub = dest/"submission"
    timing = {}
    if args.action == "run":
        provider = job["label"].split(":",1)[0]
        verify_launcher(plan)
        full = ten.frozen(key)
        archive = ROOT/full["archive"]
        PROVIDERS[provider].launch(plan, job, full, dest, clients[provider])
        meta = read(dest/"attempt.json")
        if not meta["usable"]:
            cause = meta["alerts"] + meta["failures"] + meta["reroutes"]
            if meta.get("invalidLines"):
                cause.append("invalid-event")
            if meta.get("timeout"):
                cause.append("timeout")
            raise RuntimeError("客户端无效 " + (", ".join(cause) or meta["identity"]))
        values=timing_info(meta)
        values.update(ten.changes(archive,read(dest/"files.json")))
        return values
    if args.action == "calibrate":
        reference(key,sub)
    else:
        source = args.source.resolve()
        if args.action == "replay":
            original = source/job["id"]
            orig_files = read(original/"files.json")
            orig_files_hash = files_digest(orig_files)
            require_receipts = plan.get("origin") == "run"
            if (original/"attempt.json").exists():
                meta = read(original/"attempt.json")
                if meta.get("usable") is not True:
                    raise RuntimeError("原客户端无效，未计入复验")
                expected_provider, sep, expected_model = job["label"].partition(":")
                if not sep or meta.get("provider") != expected_provider or meta.get("key") != key:
                    raise ValueError("原客户端记录与计划中的渠道或题号不符")
                if not isinstance(meta.get("run"), str) or not meta["run"]:
                    raise ValueError("原客户端记录缺少运行编号")
                if not isinstance(meta.get("elapsedMs"), int) or meta["elapsedMs"] < 0:
                    raise ValueError("原客户端记录缺少有效耗时")
                if not isinstance(meta.get("filesHash"), str) or meta["filesHash"] != orig_files_hash:
                    raise ValueError("原客户端记录与封存交付文件摘要不符")
                req_path = original/"request.json"
                if require_receipts and not req_path.is_file():
                    raise ValueError("缺少原始请求记录，未计入复验")
                req = None
                if req_path.is_file():
                    req = read(req_path)
                    full = ten.frozen(key)
                    if (req.get("provider") != expected_provider or req.get("key") != key
                            or req.get("archive") != full["starterSha256"]
                            or req.get("promptHash") != full["promptHash"]):
                        raise ValueError("原请求记录与计划题包或提示不符")
                    if req.get("run") != meta["run"]:
                        raise ValueError("原客户端记录与原请求运行编号不符")
                    if expected_provider != "opencode":
                        if req.get("model") != expected_model or req.get("effort") != plan.get("effort"):
                            raise ValueError("原请求记录与计划型号或档位不符")
                    else:
                        spec = plan["opencode"][job["label"]]
                        if req.get("requested") != spec["requested"] or req.get("variant") != spec["variant"]:
                            raise ValueError("原 OpenCode 请求记录与计划型号或档位不符")
                scores_path = source/"scores.json"
                if require_receipts and not scores_path.is_file():
                    raise ValueError("缺少原始成绩记录，未计入复验")
                if scores_path.is_file():
                    orig_scores = read(scores_path)
                    orig_entry = next((e for e in orig_scores.get("entries", []) if e.get("id") == job["id"]), None)
                    if require_receipts and orig_entry is None:
                        raise ValueError("原始成绩记录缺少该任务条目")
                    if orig_entry:
                        if orig_entry.get("key") != key or orig_entry.get("label") != job["label"]:
                            raise ValueError("原成绩记录与计划任务或型号不符")
                        if orig_entry.get("ms") != meta["elapsedMs"]:
                            raise ValueError("原客户端耗时与归档成绩记录不符")
                        if orig_entry.get("run") != meta["run"]:
                            raise ValueError("原客户端运行编号与归档成绩记录不符")
                        if orig_entry.get("filesHash") != orig_files_hash:
                            raise ValueError("原交付摘要与归档成绩记录不符")
                if expected_provider == "opencode":
                    spec = plan["opencode"][job["label"]]
                    events_path = original/"events.jsonl"
                    if (any(meta.get(k) != v for k, v in spec.items())
                            or not events_path.is_file()
                            or sha(events_path.read_bytes()) != meta.get("eventsHash")):
                        raise ValueError("原 OpenCode 型号、配置或事件摘要不符")
                    shutil.copyfile(events_path, dest/"events.jsonl")
                else:
                    if meta.get("sealed") is not True:
                        raise ValueError("原客户端交付未完成封存")
                    isolation = meta.get("isolation")
                    if not isinstance(isolation, dict) or isolation.get("run") != meta["run"]:
                        raise ValueError("原客户端隔离凭据运行编号不符")
                    if (meta.get("requested") != expected_model or meta.get("effort") != plan.get("effort")
                            or (meta.get("observed") and any(m != expected_model for m in meta["observed"]))):
                        raise ValueError("原客户端型号或档位与计划不符")
                timing = timing_info(meta)
                write(dest/"attempt.json", meta)
                if req is not None:
                    write(dest/"request.json", req)
            elif require_receipts:
                raise RuntimeError("缺少原始客户端记录，未计入复验")
            source = original/"submission"
            if file_tree(source) != orig_files:
                raise ValueError("原交付摘要不符")
        initial = file_tree(source)
        shutil.copytree(source,sub,symlinks=True,ignore=shutil.ignore_patterns(".git"))
        if file_tree(sub)!=initial:
            raise ValueError("复制后提交内容不一致")
    write(dest/"files.json",file_tree(sub))
    return timing


def batch(args, plan, clients):
    out = new_output(args)
    print("结果目录", out, flush=True)
    write(out/"plan.json",plan)
    rows = [{**j,"status":"WAIT"} for j in plan["entries"]]
    publish = args.action=="run" and plan.get("board")
    if publish:
        ten.BOARD.mkdir(mode=0o700,parents=True,exist_ok=True)
    def refresh(finished=False):
        render(out,plan,rows,finished=finished)
        if publish:
            ten.board_rows(out,plan,rows,finished)
    def update(row, **values):
        row.update(values)
        write(out/row["id"]/"status.json",row)
        refresh()
        score_text = f"{row['score']}/100" if "score" in row else row.get("points","")
        print(row["label"],row["key"],row["status"],score_text,row.get("error",""),flush=True)
    def grade_one(job):
        dest = out/job["id"]
        verify_launcher(plan)
        result = judge(job["key"],dest,plan["tasks"][job["key"]])
        verify_launcher(plan)
        if args.action=="replay":
            old = read(args.source/job["id"]/"grade.json")
            new = read(dest/"grade.json")
            same = all(old.get(k)==new.get(k) for k in ("passed","score","rawScore","baselineScore","deliveryPenalty","scoreBreakdown","level","tier","points","maximum","checks","reviewEvidence"))
            if same and job["key"] == "ledger-audit":
                ob, nb = old.get("benchmark") or {}, new.get("benchmark") or {}
                same = all(ob.get(k)==nb.get(k) for k in (
                    "tier1Passed","tier1Total","tier2Passed","tier2Total","tier3Passed","tier3Total","peakCorrect","tier"
                ))
            result["matches"] = same
        return result
    with ThreadPoolExecutor(plan["jobs"] if args.action=="run" else 1) as dev, ThreadPoolExecutor(1) as scoring:
        todo={}
        for row in rows:
            dest=out/row["id"]
            dest.mkdir()
            todo[dev.submit(prepare,args,plan,dict(row),dest,clients)] = (row,False)
        refresh()
        while todo:
            try:
                done=next(as_completed(todo,timeout=3 if publish else None))
            except PoolTimeout:
                refresh()
                continue
            row,scored=todo.pop(done)
            try:
                values=done.result()
                if scored:
                    update(row,**values)
                else:
                    update(row,status="JUDGE",**values)
                    todo[scoring.submit(grade_one,dict(row))]=(row,True)
            except Exception as e:
                path=out/row["id"]/"attempt.json"
                if row["label"].startswith("opencode:") and path.is_file():
                    row.update(timing_info(read(path)))
                update(row,status="INVALID",error=str(e)[:800])
    refresh(finished=True)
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
    with ExitStack() as resources:
        return run_checked(args, plan, resources)


def run_checked(args, plan, resources):
    clients={}
    for name in getattr(args,"model",None) or []:
        provider=name.split(":",1)[0]
        if provider in clients:continue
        clients[provider], receipt = PROVIDERS[provider].check(plan, resources)
        plan.setdefault("clients",{})[provider] = receipt
    if args.action=="check":
        print(json.dumps({"tasks":list(plan["tasks"]),"system":plan["system"],"clients":plan.get("clients",{})},indent=2))
        return 0
    print("本批模型作答次数",plan["calls"],flush=True)
    if args.action=="run" and "opencode" in plan:
        print("OpenCode 请求上限",plan["openCodeMaxRequests"] or "不限",
              "估算金额上限（元）",plan["openCodeBudgetCny"] or "不限",flush=True)
    return batch(args,plan,clients)


if __name__=="__main__":
    try:
        sys.exit(main())
    except (OSError,ValueError,RuntimeError,KeyError,subprocess.SubprocessError) as exc:
        print("运行未完成",exc,file=sys.stderr)
        sys.exit(2)
