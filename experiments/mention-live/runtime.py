"""Prepare a fresh, isolated tool and dependency cache for the repository trial."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import tempfile
import zipfile

from prepare import HERE, ROOT, SPEC, REV, ARCHIVE, recreate
import sys
sys.path.insert(0,str(ROOT/'experiments/bench'))
from go_checks import IMAGE

GO="1.27.5"
PG="postgres:16-alpine@sha256:e7642ac3e515e24afb33f63eb6a21f3326e4c0ae6110129f5ef206ee48502c93"


def run(*args,**options):
    return subprocess.run(list(map(str,args)),check=True,**options)


def toolchain(target,osname,env):
    ident=f"golang.org/toolchain@v0.0.1-go{GO}.{osname}-arm64"
    src=json.loads(run("go","mod","download","-json",ident,env=env,capture_output=True).stdout)
    if src["Version"]!=ident.split("@")[1] or not src.get("Sum"):
        raise ValueError("Go 工具链校验失败")
    shutil.copytree(src["Dir"],target)
    target.chmod(0o755)
    for p in target.rglob('*'):
        name=p.relative_to(target).as_posix()
        if p.is_symlink():
            raise ValueError("工具链中存在链接")
        p.chmod(0o755 if p.is_dir() or name.startswith(("bin/","pkg/tool/")) else 0o644)
        if p.name=="_go.mod":
            p.rename(p.with_name("go.mod"))


def prepare_runtime(root,archive):
    if sys.platform!="darwin" or os.uname().machine!="arm64":
        raise RuntimeError("当前离线作答工具链只校准了 Apple Silicon")
    if any(root.iterdir()):
        raise ValueError("请使用空目录，避免改变已封存的构建环境")
    for image in [IMAGE,PG]:
        run("docker","image","inspect",image,stdout=subprocess.DEVNULL)
    kit=root/"toolkit"
    kit.mkdir(mode=0o755)
    seed=root/"seed"
    seed.mkdir()
    with tempfile.TemporaryDirectory(dir=root) as t:
        tmp=Path(t)
        package=tmp/"starter.zip"
        recreate(archive,package)
        with zipfile.ZipFile(package) as z:
            z.extractall(seed)
        env=dict(HOME=t,PATH=os.environ["PATH"],GOENV="off",GOPATH=t,GOCACHE=str(tmp/"cache"),
                 GOMODCACHE=str(tmp/"modules"),GOTOOLCHAIN="local",GOPROXY="https://proxy.golang.org",
                 GOSUMDB="sum.golang.org",GOAUTH="off",CGO_ENABLED="0",GOMAXPROCS="5")
        toolchain(kit/"mac","darwin",env)
        toolchain(kit/"go","linux",env)
        server=seed/"server"
        env.update(GOMODCACHE=str(kit/"mods"),GOROOT=str(kit/"mac"),GOWORK=str(server/"go.work"))
        for platform in ("darwin","linux"):
            run(kit/"mac/bin/go","list","-deps","-test","./...","./public/...",cwd=server,
                stdout=subprocess.DEVNULL,env=dict(env,GOOS=platform))
        run("chmod","-R","a+rX",kit,seed)
        run("tar","-cf",root/"sdk.tar","mac","mods",cwd=kit,env=dict(os.environ,COPYFILE_DISABLE="1"))
        h=hashlib.sha256()
        with (root/"sdk.tar").open('rb') as f:
            for b in iter(lambda:f.read(1<<20),b""):h.update(b)
        (root/"toolkit.sha256").write_text(h.hexdigest()+"\n")
        # Only pinned upstream is used to warm the compiler cache. No submission
        # or user profile enters the image. Future builds use disposable layers.
        name="mm-prepare-"+secrets.token_hex(8)
        environ=dict(HOME="/tmp",GOCACHE="/tmp/prebuilt",GOMODCACHE="/opt/offline/mods",
                     GOPATH="/tmp/gopath",GOENV="off",GOROOT="/opt/offline/go",GOTOOLCHAIN="local",
                     GOPROXY="off",GOSUMDB="off",CGO_ENABLED="0",PATH="/opt/offline/go/bin:/bin:/usr/bin",
                     GOMAXPROCS="6")
        run("docker","create","--name",name,"--network=none","--user=65532:65532",
            "--cap-drop=ALL","--security-opt=no-new-privileges","--memory=5300m","--cpus=6",
            *[x for k,v in environ.items() for x in ("-e",k+"="+v)],"-v",str(server)+":/srv:ro",
            "-w","/srv",IMAGE,"sh","-ec","go build -trimpath -buildvcs=false -o /dev/null ./... ./public/... && "
            "go build -trimpath -buildvcs=false -ldflags='-s -w' -o /tmp/old ./cmd/mattermost")
        try:
            run("docker","cp",kit,name+":/opt/offline")
            run("docker","start","-a",name)
            run("docker","cp",name+":/tmp/old",root/"old")
            (root/"old").chmod(0o755)
            ident=run("docker","commit","--change",'CMD ["go","version"]',name,
                      capture_output=True,text=True).stdout.strip()
            (root/"builder.id").write_text(ident+"\n")
        finally:
            run("docker","rm","-f",name)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache",type=Path,required=True)
    parser.add_argument("--source",type=Path,default=ROOT/".local/unread-pilot/source.tgz")
    args=parser.parse_args()
    args.cache.mkdir(mode=0o700,exist_ok=True,parents=True)
    prepare_runtime(args.cache.resolve(),args.source.resolve())
