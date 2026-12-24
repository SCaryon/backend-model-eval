"""Package only source, launch dependencies and public fixtures. Never include a local profile."""
from pathlib import Path
import argparse
import hashlib
import json
import zipfile

import ten
from intake import format_check
from registry import CONTROLS

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def files():
    yield "README.md", HERE / "README.md"
    yield "OPENCODE.md", HERE / "OPENCODE.md"
    yield "experiments/bench/relay.go.txt", HERE/"relay.go.txt"
    for path in sorted(HERE.iterdir()):
        if path.suffix in (".py",".mjs",".md") or path.name in ("lan_board.html", "ten_tasks.json"):
            yield path.relative_to(ROOT).as_posix(), path
    yield "experiments/bench/official/catalog.json", HERE/"official/catalog.json"
    # Only the registered tasks and their frozen judges. Never copy a result directory.
    for key in ten.ALL:
        task = ten.frozen(key)
        format_check(ROOT/task["archive"],task["starterSha256"])
        for name in {task["archive"], *task["judges"]}:
            if not name.startswith("experiments/") or ".." in Path(name).parts:
                raise ValueError(name)
            yield name, ROOT/name
    for key in ten.ALL:
        if key in CONTROLS:
            continue
        name = Path(ten.frozen(key)["archive"]).parent.name
        for doc in ("BOUNDS.md","TASK.md","PRD.md"):
            path = HERE.parent/name/doc
            if path.is_file():
                yield path.relative_to(ROOT).as_posix(), path
    for name in CONTROLS:
        task = HERE.parent / name
        for name in ("BOUNDS.md","TASK.md","README.md","assemble.py","test_harness.py"):
            p = task/name
            if p.is_file():
                yield p.relative_to(ROOT).as_posix(),p
        for directory in (task/"files", task/"testdata"):
            if directory.exists():
                for p in sorted(directory.rglob("*")):
                    if p.is_file() and p.suffix in (".md",".go",".mod",".txt",".json"):
                        yield p.relative_to(ROOT).as_posix(),p
    for name in ("experiments/repo-triage/sandbox.mjs",
                 "v191/medium/plan.mjs","v191/medium/flags.json"):
        yield name, ROOT/name
    for module in ("box","collect","contract","isolation","command-guard","tool-policy","judge","lib","metadata","plan"):
        path = ROOT/"v191/runner"/(module+".mjs")
        yield path.relative_to(ROOT).as_posix(),path


def handouts(target):
    tasks = {key:ten.frozen(key) for key in ten.ALL}
    for task in tasks.values():
        format_check(ROOT/task["archive"],task["starterSha256"])
    target.parent.mkdir(exist_ok=True,parents=True)
    with zipfile.ZipFile(target,"x") as z:
        for key,task in tasks.items():
            z.writestr(zipfile.ZipInfo(key+".zip",(2026,1,1,0,0,0)),(ROOT/task["archive"]).read_bytes())
    with zipfile.ZipFile(target) as z:
        if z.testzip() or any(hashlib.sha256(z.read(k+".zip")).hexdigest()!=v["starterSha256"]
                              for k,v in tasks.items()):
            raise ValueError("起始包校验失败")
    print(target, len(tasks), hashlib.sha256(target.read_bytes()).hexdigest())


def pack(target):
    items={}
    for name,p in files():
        if p.is_symlink() or not p.is_file() or name in items:
            raise ValueError(name)
        items[name]=p.read_bytes()
    hashes={k:hashlib.sha256(v).hexdigest() for k,v in sorted(items.items())}
    items["sha256.json"]=(json.dumps(hashes,indent=2)+"\n").encode()
    target.parent.mkdir(exist_ok=True,parents=True)
    with zipfile.ZipFile(target,"x",zipfile.ZIP_DEFLATED) as z:
        for key,content in sorted(items.items()):
            info=zipfile.ZipInfo(key,(2026,1,1,0,0,0))
            info.external_attr=0o644<<16
            z.writestr(info,content,compress_type=zipfile.ZIP_DEFLATED)
    with zipfile.ZipFile(target) as z:
        if z.testzip() or any(hashlib.sha256(z.read(k)).hexdigest()!=v for k,v in hashes.items()):
            raise ValueError("打包校验失败")
    print(target, len(items), hashlib.sha256(target.read_bytes()).hexdigest())


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("output",type=Path)
    parser.add_argument("--starters-only", action="store_true", help="仅导出正式题库的作答起始包")
    args=parser.parse_args()
    (handouts if args.starters_only else pack)(args.output)
