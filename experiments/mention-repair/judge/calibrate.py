"""Qualify the pilot with the starter, fixed implementation and behavioral controls."""
import argparse
import concurrent.futures
import json
from pathlib import Path
from checks import GROUPS, Worker, exercise, provision
from lab import CACHE, Lab
from live import verify_live
from variants import trusted_build, digest, FAULTS


from business import test, integrated


def trial(mode):
    program=trusted_build(mode)
    control=mode in FAULTS
    groups=["basic",FAULTS[mode][3]] if control else GROUPS
    scores=test(program,groups)
    if not control:
        scores["live"]=integrated(program)
    failed=[k for k,v in scores.items() if not v["ok"]]
    if control:
        valid=failed==groups[1:]
    elif mode=="starter":
        valid="basic" not in failed and "live" in failed and "history" in failed
    else:
        valid=not failed
    print(mode, "OK" if valid else "CHECK",failed,flush=True)
    return {"sha256":digest(program),"expected_behavior":valid,"groups":scores}


def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--out",type=Path,required=True)
    ap.add_argument("modes",nargs="*")
    args=ap.parse_args()
    output=args.out.resolve()
    output.mkdir(parents=True,exist_ok=False)
    modes=args.modes or ["reference","starter",*FAULTS]
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        jobs={pool.submit(trial,mode):mode for mode in modes}
        report={}
        for job in concurrent.futures.as_completed(jobs):
            mode=jobs[job]
            try:
                row=job.result()
            except Exception as e:
                print(mode,type(e).__name__,str(e)[-330:],flush=True)
                row={"expected_behavior":False,"review":type(e).__name__}
            report[mode]=row
            (output/(mode+".json")).write_text(json.dumps(row,ensure_ascii=False,indent=2)+"\n")
    results={"source":"dee298cebdb043ac3398c7e025ff7805715684c8","server":digest(CACHE/"mattermost"),
             "calibration":{m:report[m] for m in modes}}
    (output/"results.json").write_text(json.dumps(results,ensure_ascii=False,indent=2)+"\n")
    if not all(r["expected_behavior"] for r in report.values()):
        raise SystemExit(1)


if __name__=="__main__":
    main()
