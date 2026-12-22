"""Issue #2 compatibility adapter. Stage a private copy of the maintained compat protocol."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/"experiments/bench"))
from engine import HERE, ROOT, file_tree, read, sha, write
import opencode_runner as oc
from opencode_meter import FRONTIER, profile


def node(root, code):
    return subprocess.check_output(["node","--input-type=module","-e",code],cwd=root,text=True).strip()


def stage(root, spec, client):
    # build/launch/round require the active plan on disk to equal the frozen batch.
    # Never rewrite the shared plan, historical receipts or ongoing Docker locks.
    for name in ("compat","stage1"):
        shutil.copytree(ROOT/"archive"/name,root/name,ignore=shutil.ignore_patterns("__pycache__"))
    (root/".local").mkdir()
    path=root/"compat/plan.json"
    plan=read(path)
    candidate=dict(id="candidate",model=spec["requested"],name=spec["requested"],
                   tool="opencode",effort=spec["variant"])
    plan.update(models=["candidate"],candidates=[candidate],maxConcurrentPerCLI=1)
    write(path,plan)
    batch=root/"runs/domestic"
    task=batch/"task"
    task.mkdir(parents=True)
    shutil.copyfile(path,batch/"plan.json")
    frozen=json.loads(node(root,"""
        import fs from 'node:fs'
        import {read,hash,hashes,publicInput,digest} from './compat/catalog.mjs'
        const plan=read('compat/plan.json')
        for (const name of plan.inputs) fs.writeFileSync('runs/domestic/task/'+name, publicInput(name))
        const runnerFiles=hashes()
        console.log(JSON.stringify({runnerFiles,runtime:digest(JSON.stringify(runnerFiles)),plan:hash('compat/plan.json')}))
    """))
    files=[Path(__file__).resolve(),*(HERE/name for name in
           ("opencode_runner.py","opencode_meter.py","engine.py","install_opencode.py","relay.go.txt"))]
    frozen.update(files=file_tree(task),prompt=plan["preamble"],limit=plan["maxSeconds"],
                  cli={"opencode":dict(client,sha256=client["binary"])},profile=spec,seed=plan["seed"],
                  collector={f.relative_to(ROOT).as_posix():sha(f.read_bytes()) for f in files})
    write(batch/"inputs.json",frozen)
    return batch


def seal(batch, meta):
    out=batch/"candidate"
    plan=read(batch/"plan.json")
    frozen=read(batch/"inputs.json")
    tree=file_tree(out/"submission") if meta["usable"] else {}
    original=frozen["files"]
    changes=sorted(k for k in original.keys()|tree.keys() if original.get(k)!=tree.get(k))
    valid=(meta["usable"] and set(changes)==set(plan["required"]) and
           all(k in tree and 0<(out/"submission"/k).stat().st_size<=1024*1024 for k in plan["required"]))
    output={}
    if valid:
        for name in plan["required"]:
            target=out/(name+".txt")
            shutil.copyfile(out/"submission"/name,target)
            target.chmod(0o444)
            output[name]=sha(target.read_bytes())
    config=node(batch.parents[1],"""
        import {digest,read} from './compat/catalog.mjs'
        console.log(digest(JSON.stringify(read('runs/domestic/inputs.json'))))
    """)
    meta.update(model="candidate",engine="opencode",effort=meta["variant"],cli=meta["version"],
                collector=frozen["collector"]["compat/opencode.py"],configHash=config,submitted=valid,
                elapsedMS=meta["elapsedMs"],startedAt=meta["started"],finishedAt=meta["ended"],
                changes=changes,frozen=output)
    write(out/"attempt.json",meta)
    return valid


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--model",required=True,choices=[n for n in FRONTIER if n.startswith("bailian/")])
    p.add_argument("--out",type=Path,required=True)
    p.add_argument("--live-once",action="store_true",help="一次真实作答并执行原有 compat/round.mjs")
    args=p.parse_args()
    root=args.out.resolve()
    if any(d in root.parents for d in (ROOT/"archive/compat",ROOT/"archive/stage1")):
        p.error("输出目录不得嵌套在被复制的协议目录内")
    spec=profile("opencode:"+args.model,None,None)
    spec["configHash"]=oc.digest(oc.config(spec))
    if not args.live_once:
        print(json.dumps(spec,indent=2))
        return
    root.mkdir(mode=0o700,parents=True,exist_ok=False)
    client=oc.check([spec])
    batch=stage(root,spec,client)
    frozen=read(batch/"inputs.json")
    out=batch/"candidate"
    out.mkdir()
    with tempfile.TemporaryDirectory(prefix="orderbench-") as tmp:
        work=Path(tmp).resolve()
        shutil.copytree(batch/"task",work,dirs_exist_ok=True)
        meta=oc.answer(work,frozen["prompt"],out,"compat",oc.digest(frozen["files"]),spec,client)
    if not seal(batch,meta):
        raise SystemExit("无有效双文件交付，请查看 attempt.json")
    subprocess.run(["node","compat/round.mjs","domestic","shapes-domestic"],cwd=root,check=True)


if __name__=="__main__":
    main()
