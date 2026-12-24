"""Compatibility command. All grades and receipts come from the shared CLI."""
import argparse
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0,str(ROOT/"experiments/bench"))
from candidate import prepare_source
from intake import InvalidDelivery


def stage(source, dest):
    prepare_source("mention-repair",source,dest)


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("directory",type=Path)
    parser.add_argument("--out",type=Path,required=True)
    args=parser.parse_args()
    out=args.out.resolve()
    if out.exists():
        raise SystemExit("choose a new output file")
    batch=out.with_name(out.name+".batch")
    rc=subprocess.call([sys.executable,"-B","experiments/bench/cli.py","grade","mention-repair",
                        str(args.directory.resolve()),"--out",str(batch)],cwd=ROOT)
    grade=batch/"job-01/grade.json"
    if rc not in (0,1) or not grade.is_file():
        raise SystemExit(rc or 2)
    report=json.loads(grade.read_bytes())
    report["status"]="pass" if report["passed"] else "fail"
    with out.open("x") as stream:
        json.dump(report,stream,indent=2,ensure_ascii=False)
        stream.write("\n")
    raise SystemExit(rc)
