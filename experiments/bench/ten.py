"""Verify the official bank and pass each intact delivery to its native grader."""
import os
import json
import time
import zipfile
from pathlib import Path

from engine import ROOT, fingerprint, read, sha, write, file_tree, files_digest
from registry import ALL, CONTROLS, RAW, REGISTRY, CANDIDATES
from scoring import SCORING_SHA

BANK_SHA = sha(RAW)
SCORE_SHA = SCORING_SHA
BOARD = ROOT / ".local/bench-board" / sha((BANK_SHA + ":" + SCORE_SHA).encode())


def frozen(key):
    raw = REGISTRY.read_bytes()
    if sha(raw) != BANK_SHA:
        raise ValueError("发题清单已改变，请重新生成计划")
    if key in CANDIDATES:
        spec = CANDIDATES[key]
        folder = ROOT/"experiments"/key
        config = folder/"candidate.json"
        if read(config) != spec:
            raise ValueError("试题配置已改变")
        path = Path(".local/bench-candidates")/key/spec["starterSha256"]/"starter.zip"
        deps = [config, *sorted((folder/"judge").glob("*.py"))]
        task = dict(archive=path.as_posix(), title=spec["title"], starterSha256=spec["starterSha256"],
                    judges={p.relative_to(ROOT).as_posix():sha(p.read_bytes()) for p in deps})
        if spec.get("repository"):
            task["promptHash"] = spec["promptHash"]
            task["repository"] = True
            for module in ["repository.py", "go_checks.py", "intake.py", "wire.py"]:
                n = "experiments/bench/" + module
                task["judges"][n] = sha((ROOT/n).read_bytes())
        if not (ROOT/path).is_file():
            raise ValueError(f"缺少冻结试题包 {key}，请先运行该题的离线准备程序")
        if "runtime" in spec:
            runtime = spec["runtime"]
            directory = Path(os.environ.get(runtime["env"],ROOT/runtime["default"]))
            task["runtime"] = {}
            for name in runtime["files"]:
                data = directory/name
                task["runtime"][name] = (files_digest(file_tree(data)) if data.is_dir()
                                         else sha(data.read_bytes()))
        if sha((ROOT/path).read_bytes()) != task["starterSha256"]:
            raise ValueError("冻结试题包与配置不一致")
        return task
    task = json.loads(raw)[key]
    if any(sha((ROOT/n).read_bytes())!=h for n,h in task["judges"].items()):
        raise ValueError("当前裁判与正式榜不一致 "+key)
    if sha((ROOT/task["archive"]).read_bytes())!=task["starterSha256"]:
        raise ValueError("当前题包与正式榜不一致 "+key)
    if key in ("split", "move"):
        archive = ROOT / task["archive"]
        catalog = read(archive.parents[1] / "catalog.json")
        rows = [r["sha"] for r in catalog["profiles"] if r["key"] == key]
        if rows != [task["starterSha256"]]:
            raise ValueError("验收目录与发题包不一致 "+key)
    return task


def inputs(key):
    task = frozen(key)
    if key not in CONTROLS:
        return task
    native = fingerprint(key)
    if native["starter.zip"] != task["starterSha256"]:
        raise ValueError("原生入口和正式清单不一致 "+key)
    return native


def changes(archive, files):
    with zipfile.ZipFile(archive) as z:
        original={n:sha(z.read(n)) for n in z.namelist() if not n.endswith("/")}
    edited=[n for n in original.keys()|files.keys() if original.get(n)!=files.get(n) and n.endswith(".go")]
    business=[n for n in edited if not n.endswith("_test.go") and "vendor/" not in n and "third_party/" not in n]
    return dict(businessFiles=len(business),packages=len({os.path.dirname(n) for n in business}),
                tests=sum(n.endswith("_test.go") and n in files for n in edited))


def trial_bank(tasks):
    return json.dumps(tasks,ensure_ascii=False,sort_keys=True,indent=2).encode()+b"\n"


def board_rows(out,plan,rows,finished):
    # Only publish fresh runs made against this exact bank and scoring rubric.
    board=BOARD
    bank=BANK_SHA
    if plan.get("trial"):
        raw=trial_bank(plan["tasks"])
        bank=sha(raw)
        base=out/"trial-board"
        base.mkdir(mode=0o700,exist_ok=True)
        source=base/"tasks.json"
        if not source.exists():
            source.write_bytes(raw)
        if source.read_bytes()!=raw:
            raise ValueError("独立试跑榜题目发生变化")
        board=base/"entries"/sha((bank+":"+SCORE_SHA).encode())
        board.mkdir(mode=0o700,parents=True,exist_ok=True)
    if plan["mode"] != "run" or plan.get("bankSha256") != bank or plan.get("scoringSha256", SCORE_SHA) != SCORE_SHA:
        raise ValueError("本榜只收录当前正式题库与当前评分规则的新作答")
    stamp = int(time.time()*1000)
    for label in dict.fromkeys(row["label"] for row in rows):
        provider, model = label.split(":",1)
        p = plan.get("opencode", {}).get(label) or {"variant":plan["effort"], "requested":model, "channel":provider}
        team = label+"@"+p["variant"]
        slug = sha((team+str(out)).encode())[:16]
        path = board/(slug+".json")
        records = []
        for row in rows:
            if row["label"]!=label:
                continue
            job = out/row["id"]
            item = {k:row[k] for k in ("key","status","ms","score","rawScore","baselineScore","deliveryPenalty","maxScore","scoreBreakdown",
                                       "points","businessFiles","packages","tests","identity") if k in row}
            item.update(id=slug+"-"+row["id"], provider=provider, label=team, variant=p["variant"],
                        model=p["requested"], channel=p["channel"], maximum=(len(CANDIDATES[row["key"]]["groups"]) if plan.get("trial") else ALL[row["key"]]),
                        attempted=(job/"request.json").is_file())
            if item["attempted"]:
                item["started"]=int((job/"request.json").stat().st_mtime*1000)
                if item["status"]=="WAIT":
                    item["status"]="DEV"
            if row["key"]=="move" and "testDetection" in row:
                detection=row["testDetection"]
                item["testDetectionScore"]=detection.get("score")
                item["testDetectionTotal"]=detection.get("total",8)
                for group in ("service", "migration"):
                    item[group+"DetectionScore"]=detection.get("groups",{}).get(group,{}).get("score")
            if row["status"]=="FAIL":
                item["failed"]=row.get("failed",[])
            if row["status"]=="INVALID":
                reason = row.get("error","")
                item["reason"] = next((s for s in ("output-limit","budget-limit","request-limit","model-mismatch",
                                                    "incomplete-session","timeout") if s in reason),"unknown")
            if item["status"]=="INVALID" and provider=="opencode" and (job/"attempt.json").is_file():
                from lan_board import apply_timeout
                apply_timeout(item,read(job/"attempt.json"))
            records.append(item)
        write(path,dict(bankSha256=plan["bankSha256"],scoringSha256=SCORE_SHA,entries=records,now=stamp,finished=finished))
