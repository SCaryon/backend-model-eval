"""Package only source, launch dependencies and public fixtures. Never include a local profile."""
from pathlib import Path
import argparse
import hashlib
import json
import zipfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def files():
    yield "README.md", HERE / "README.md"
    for path in sorted(HERE.iterdir()):
        if path.suffix in (".py",".mjs",".md"):
            yield path.relative_to(ROOT).as_posix(), path
    for name in ("raft-kv","csms-ghost","lsm-quant","ledger-audit"):
        task = HERE.parent / name
        for name in ("BOUNDS.md","TASK.md","README.md","assemble.py","grade.py","manifest.json",
                     "oracle_test.go.txt","sandbox.mjs","starter.zip","test_harness.py"):
            p = task/name
            if p.is_file():
                yield p.relative_to(ROOT).as_posix(),p
        for directory in (task/"files", task/"testdata"):
            if directory.exists():
                for p in sorted(directory.rglob("*")):
                    if p.is_file() and p.suffix in (".md",".go",".mod",".txt",".json"):
                        yield p.relative_to(ROOT).as_posix(),p
    for name in ("experiments/csms-parking/starter.zip","experiments/repo-triage/sandbox.mjs",
                 "v191/medium/plan.mjs","v191/medium/flags.json"):
        yield name, ROOT/name
    for module in ("box","collect","contract","isolation","judge","lib","metadata","plan"):
        path = ROOT/"v191/runner"/(module+".mjs")
        yield path.relative_to(ROOT).as_posix(),path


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
    pack(parser.parse_args().output)
