"""Prepare a fresh, isolated tool and dependency cache for the repository trial."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import secrets
import shutil
import subprocess
import tarfile
import tempfile
import zipfile

from prepare import HERE, ROOT, SPEC, REV, ARCHIVE, recreate
import sys
sys.path.insert(0,str(ROOT/'experiments/bench'))
from engine import file_tree, files_digest, write
from go_checks import IMAGE

GO="1.27.5"
PG="postgres:16-alpine@sha256:e7642ac3e515e24afb33f63eb6a21f3326e4c0ae6110129f5ef206ee48502c93"


def run(*args,**options):
    return subprocess.run(list(map(str,args)),check=True,**options)


def host_platform():
    osname = {"darwin": "darwin", "linux": "linux"}.get(sys.platform)
    raw_arch = platform.machine().lower()
    arch = {"arm64": "arm64", "aarch64": "arm64", "x86_64": "amd64", "amd64": "amd64"}.get(raw_arch)
    if not osname or not arch:
        raise RuntimeError(f"当前平台暂不支持离线工具链准备: {sys.platform}/{raw_arch}")
    return osname, arch


def container_arch(image=IMAGE):
    raw = run("docker", "image", "inspect", "-f", "{{.Architecture}}", image, capture_output=True, text=True).stdout.strip().lower()
    arch = {"arm64": "arm64", "aarch64": "arm64", "amd64": "amd64", "x86_64": "amd64"}.get(raw)
    if not arch:
        raise RuntimeError(f"不支持的构建容器架构: {raw}")
    return arch


def toolchain(target,osname,arch,env):
    ident=f"golang.org/toolchain@v0.0.1-go{GO}.{osname}-{arch}"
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


def deterministic_tar(source_dir, members, dest_tar):
    """Pack members in deterministic sorted order with zeroed timestamps and ownership."""
    with tarfile.open(dest_tar, "w") as tf:
        for top in members:
            base = source_dir / top
            items = [base, *sorted(base.rglob("*"))]
            for p in items:
                rel = p.relative_to(source_dir).as_posix()
                st = p.lstat()
                if p.is_symlink():
                    raise ValueError("工具链打包不允许符号链接: " + rel)
                ti = tarfile.TarInfo(rel)
                ti.mtime = 0
                ti.uid = 0
                ti.gid = 0
                ti.uname = ""
                ti.gname = ""
                if p.is_dir():
                    ti.type = tarfile.DIRTYPE
                    ti.mode = 0o755
                    tf.addfile(ti)
                elif p.is_file():
                    ti.type = tarfile.REGTYPE
                    ti.mode = 0o755 if (st.st_mode & 0o111) else 0o644
                    ti.size = st.st_size
                    with p.open("rb") as fp:
                        tf.addfile(ti, fp)


def mods_index_sha(mods_dir):
    """Deterministic digest of offline Go module file inventory (paths and sizes)."""
    entries = []
    for p in sorted(mods_dir.rglob("*")):
        if p.is_symlink():
            raise ValueError("离线依赖目录不允许符号链接: " + p.relative_to(mods_dir).as_posix())
        if p.is_file():
            entries.append([p.relative_to(mods_dir).as_posix(), p.stat().st_size])
    return hashlib.sha256(json.dumps(entries, ensure_ascii=False, separators=(",", ":")).encode("utf-8")).hexdigest()


def runtime_spec_payload(seed, target_arch, mods_sha=""):
    payload = {
        "goVersion": GO,
        "baseImage": IMAGE,
        "containerArch": target_arch,
        "database": PG,
        "sourceCommit": REV,
        "starterSha256": SPEC["starterSha256"],
        "seedI18nSha256": files_digest(file_tree(seed / "server/i18n")),
        "seedTemplatesSha256": files_digest(file_tree(seed / "server/templates")),
    }
    if mods_sha:
        payload["modsIndexSha256"] = mods_sha
    return payload


def prepare_runtime(root,archive,*,target_arch=None):
    host_os, host_arch = host_platform()
    if any(root.iterdir()):
        raise ValueError("请使用空目录，避免改变已封存的构建环境")
    for image in [IMAGE,PG]:
        run("docker","image","inspect",image,stdout=subprocess.DEVNULL)
    detected_arch = container_arch(IMAGE)
    if target_arch and target_arch != detected_arch:
        raise ValueError(f"指定目标架构 {target_arch} 与固定基础镜像架构 {detected_arch} 不一致")
    target_arch = target_arch or detected_arch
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
        toolchain(kit/"host",host_os,host_arch,env)
        toolchain(kit/"go","linux",target_arch,env)
        server=seed/"server"
        env.update(GOMODCACHE=str(kit/"mods"),GOROOT=str(kit/"host"),GOWORK=str(server/"go.work"))
        for goos, goarch in dict.fromkeys(((host_os, host_arch), ("linux", target_arch))):
            run(kit/"host/bin/go","list","-deps","-test","./...","./public/...",cwd=server,
                stdout=subprocess.DEVNULL,env=dict(env,GOOS=goos,GOARCH=goarch))
        run("chmod","-R","a+rX",kit,seed)
        deterministic_tar(kit, ("host", "mods"), root/"sdk.tar")
        h=hashlib.sha256()
        with (root/"sdk.tar").open('rb') as f:
            for b in iter(lambda:f.read(1<<20),b""):h.update(b)
        (root/"toolkit.sha256").write_text(h.hexdigest()+"\n")
        # Write identical deterministic runtime-spec.json to both host cache and builder image.
        spec_data = runtime_spec_payload(seed, target_arch, mods_index_sha(kit/"mods"))
        write(root/"runtime-spec.json", spec_data)
        write(kit/"runtime-spec.json", spec_data)
        (kit/"runtime-spec.json").chmod(0o644)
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
    parser.add_argument("--target-arch",choices=("arm64","amd64"),help="显式校验并锁定目标容器架构（同架构支持跨机复验）")
    args=parser.parse_args()
    args.cache.mkdir(mode=0o700,exist_ok=True,parents=True)
    prepare_runtime(args.cache.resolve(),args.source.resolve(),target_arch=args.target_arch)
