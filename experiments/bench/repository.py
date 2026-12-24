"""Build an entire submitted repository in a fresh offline container, then test its service."""
import hashlib
import importlib
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import uuid

from engine import ROOT, sha, write
from go_checks import source_tar, IMAGE
from registry import CANDIDATES
from ten import frozen


def runtime(spec):
    data = spec["runtime"]
    return Path(os.environ.get(data["env"],ROOT/data["default"])).resolve()


def builder(spec):
    value = (runtime(spec)/"builder.id").read_text().strip()
    if not re.fullmatch(r"sha256:[0-9a-f]{64}",value):
        raise ValueError("构建环境标识无效")
    return value


def preflight(key, *, answering):
    spec=CANDIDATES[key]
    frozen(key)
    image=builder(spec)
    subprocess.run(["docker","image","inspect",image,IMAGE,spec["database"]],
                   stdout=subprocess.DEVNULL,check=True,timeout=40)
    if answering:
        digest=hashlib.sha256()
        with (runtime(spec)/"sdk.tar").open("rb") as f:
            for block in iter(lambda:f.read(1<<20),b""):
                digest.update(block)
        if digest.hexdigest()!=(runtime(spec)/"toolkit.sha256").read_text().strip():
            raise ValueError("离线工具链与冻结版本不符")
    return image


def build(spec,src,exe,diagnostic=None):
    # No mounts or host daemon socket. Each build inherits a clean copy of the
    # trusted upstream build cache. Changes are confined to its disposable layer.
    name="repo-compile-"+uuid.uuid4().hex
    cmd=["docker","run","--rm","-i","--name",name,"--pull=never","--network","none",
         "--cap-drop=ALL","--security-opt=no-new-privileges","--user=65532:65532",
         "--cpus=6","--memory=5300m","--pids-limit=850","-w","/tmp",
         builder(spec),"sh","-ec",'''
        mkdir /tmp/submission
        cd /tmp/submission
        tar --no-same-owner -xf -
        cd "$1" || exit 41
        entry=$2; shift 2
        go build -buildvcs=false -trimpath -ldflags="-s -w" -o /tmp/answer "$entry" >&2 || exit 43
        test -f /tmp/answer || exit 43
        # Report failures outside the service's dependency graph separately.
        diagnostic=0
        timeout -k 5 120 go build -buildvcs=false -trimpath -o /dev/null "$@" >&2 || diagnostic=44
        cat /tmp/answer
        exit "$diagnostic"
        ''',"compile",spec["directory"],spec["entry"],*spec["buildTargets"]]
    try:
        proc=subprocess.run(cmd,input=source_tar(src),capture_output=True,timeout=600)
    except subprocess.TimeoutExpired:
        subprocess.run(["docker","rm","-f",name],capture_output=True,timeout=30)
        raise
    if proc.returncode in (41,43):
        if diagnostic is not None:
            diagnostic.update(stage={41:"source",43:"service"}[proc.returncode],
                              stderr=proc.stderr[-2048:].decode("utf-8",errors="replace"))
        if any(x in proc.stderr.lower() for x in (b"no space left on device",b"out of memory",b"signal: killed")):
            raise RuntimeError("容器构建资源不足")
        return False
    if proc.returncode not in (0,44):
        raise RuntimeError("构建容器异常，退出码 "+str(proc.returncode))
    if not proc.stdout.startswith(b"\x7fELF"):
        return False
    if diagnostic is not None:
        diagnostic.update(allPackagesBuilt=proc.returncode==0)
        if proc.returncode==44:
            diagnostic.update(stage="extra-packages",stderr=proc.stderr[-2048:].decode("utf-8",errors="replace"))
    exe.write_bytes(proc.stdout)
    exe.chmod(0o755)
    return True


def evaluate(key,dest):
    spec=CANDIDATES[key]
    if spec.get("repository") is not True:
        raise ValueError("非仓库级试题")
    preflight(key,answering=False)
    submitted=dest/"submission"
    checks=dict(compile=False)
    report=dict(passed=False,points=0,maximum=len(spec["groups"]),checks=checks,groups={})
    with tempfile.TemporaryDirectory(prefix="grade-repository-") as work:
        exe=Path(work)/"application"
        diagnostic={}
        if not build(spec,submitted,exe,diagnostic):
            report["diagnostics"]=diagnostic
            return report
        report["diagnostics"]=diagnostic
        checks["compile"]=True
        report["built_sha256"]=sha(exe.read_bytes())
        # Import only frozen judge code. Never add candidate paths to sys.path.
        sys.path.insert(0,str(ROOT/"experiments"/key/"judge"))
        results=importlib.import_module("business").verify(exe,submitted/spec["directory"],runtime(spec))
        if list(results)!=spec["groups"] or any(type(r.get("ok")) is not bool for r in results.values()):
            raise ValueError("业务验收证据不完整")
        report["groups"]=results
        checks.update({"business."+k:v["ok"] for k,v in results.items()})
        report["points"]=sum(v["ok"] for v in results.values())
        report["passed"]=all(checks.values())
        return report


if __name__=="__main__":
    key,folder=sys.argv[1:]
    write(Path(folder)/"native.json",evaluate(key,Path(folder)))
