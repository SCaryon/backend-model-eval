"""Verify the official bank and pass each intact delivery to its native grader."""
import os
import json
import time
import zipfile

from engine import ROOT, fingerprint, read, sha, write
from registry import ALL, CONTROLS, RAW, REGISTRY
from scoring import SCORING_SHA

BANK_SHA = sha(RAW)
SCORE_SHA = SCORING_SHA
BOARD = ROOT / ".local/bench-board" / sha((BANK_SHA + ":" + SCORE_SHA).encode())


def frozen(key):
    raw = REGISTRY.read_bytes()
    if sha(raw) != BANK_SHA:
        raise ValueError("发题清单已改变，请重新生成计划")
    task = json.loads(raw)[key]
    if any(sha((ROOT/n).read_bytes())!=h for n,h in task["judges"].items()):
        raise ValueError("当前裁判与十题榜不一致 "+key)
    if sha((ROOT/task["archive"]).read_bytes())!=task["starterSha256"]:
        raise ValueError("当前题包与十题榜不一致 "+key)
    if key in ("B", "move"):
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
        raise ValueError("原生入口和十题清单不一致 "+key)
    return native


def changes(archive, files):
    with zipfile.ZipFile(archive) as z:
        original={n:sha(z.read(n)) for n in z.namelist() if not n.endswith("/")}
    edited=[n for n in original.keys()|files.keys() if original.get(n)!=files.get(n) and n.endswith(".go")]
    business=[n for n in edited if not n.endswith("_test.go") and "vendor/" not in n and "third_party/" not in n]
    return dict(businessFiles=len(business),packages=len({os.path.dirname(n) for n in business}),
                tests=sum(n.endswith("_test.go") and n in files for n in edited))


def board_rows(out,plan,rows,finished):
    # Only publish fresh runs made against this exact bank and scoring rubric.
    if plan["mode"] != "run" or plan.get("bankSha256") != BANK_SHA or plan.get("scoringSha256", SCORE_SHA) != SCORE_SHA:
        raise ValueError("本榜只收录当前正式题库与当前评分规则的新作答")
    stamp = int(time.time()*1000)
    for label in dict.fromkeys(row["label"] for row in rows):
        provider, model = label.split(":",1)
        p = plan.get("opencode", {}).get(label) or {"variant":plan["effort"], "requested":model, "channel":provider}
        team = label+"@"+p["variant"]
        slug = sha((team+str(out)).encode())[:16]
        path = BOARD/(slug+".json")
        records = []
        for row in rows:
            if row["label"]!=label:
                continue
            job = out/row["id"]
            item = {k:row[k] for k in ("key","status","ms","score","rawScore","baselineScore","deliveryPenalty","maxScore","scoreBreakdown",
                                       "points","businessFiles","packages","tests","identity") if k in row}
            item.update(id=slug+"-"+row["id"], provider=provider, label=team, variant=p["variant"],
                        model=p["requested"], channel=p["channel"], maximum=ALL[row["key"]],
                        attempted=(job/"request.json").is_file())
            if item["attempted"]:
                item["started"]=int((job/"request.json").stat().st_mtime*1000)
                if item["status"]=="WAIT":
                    item["status"]="DEV"
            benchmark=row.get("benchmark") or {}
            if row["status"]=="FAIL":
                item["failed"]=row.get("failed",[])
                if row["key"]=="ledger-audit":
                    item["benchmark"]={f"tier{i}{field}":benchmark.get(f"tier{i}{field}")
                                       for i in (1,2,3) for field in ("Passed","Total")}
                    item["benchmark"]["firstFailure"]=str(benchmark.get("firstFailure","")).split(" ",1)[0]
            if row["key"]=="ledger-audit" and "tier1Total" in benchmark:
                item["businessPassed"]=sum(benchmark[f"tier{i}Passed"] for i in (1,2,3))
                item["businessTotal"]=sum(benchmark[f"tier{i}Total"] for i in (1,2,3))
            if row["status"]=="INVALID":
                reason = row.get("error","")
                item["reason"] = next((s for s in ("output-limit","budget-limit","request-limit","model-mismatch",
                                                    "incomplete-session","timeout") if s in reason),"unknown")
            records.append(item)
        write(path,dict(bankSha256=plan["bankSha256"],scoringSha256=SCORE_SHA,entries=records,now=stamp,finished=finished))
