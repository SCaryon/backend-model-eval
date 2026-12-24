"""Build from pinned inputs. The network is used only when --fetch is explicit."""
import argparse
import json
import os
import shutil
import subprocess
import tempfile
import zipfile
from pathlib import Path
from lab import CACHE, ROOT, architecture
from intake import format_check
from variants import digest

REV="dee298cebdb043ac3398c7e025ff7805715684c8"
ARCHIVE="b2033d9e94241300a19047b29ae00da6afb9692e422da92b71d8ae09a3a5faf5"
URL="https://codeload.github.com/mattermost/mattermost/tar.gz/"+REV

def setup(fetch, rebuild):
    CACHE.mkdir(parents=True,exist_ok=True)
    source=CACHE/"source.tgz"
    if not source.exists() and fetch:
        subprocess.run(["curl","-fLsS","--retry","2",URL,"-o",source],check=True)
    if digest(source)!=ARCHIVE:
        raise ValueError("Mattermost archive hash mismatch")
    upstream=CACHE/"upstream"
    server=upstream/"server"
    if not server.exists():
        upstream.mkdir(exist_ok=True)
        prefix="mattermost-"+REV+"/"
        subprocess.run(["tar","xzf",source,"-C",upstream,"--strip-components","1",
                        prefix+"server",prefix+"LICENSE.txt"],check=True)
    if rebuild or not (CACHE/"mattermost").is_file():
        (server/"go.work").write_text("go 1.27.5\n\nuse (\n\t.\n\t./public\n)\n")
        env=dict(os.environ,GOPATH=str(CACHE/"deps"),GOMODCACHE=str(CACHE/"mods"),
            GOCACHE=str(CACHE/"cache"),GOTOOLCHAIN="go1.27.5",GOENV="off",GOFLAGS="-buildvcs=false",
            GOMAXPROCS="4",CGO_ENABLED="0",GOOS="linux",GOARCH=architecture(),GOWORK=str(server/"go.work"),
            GOPROXY="https://proxy.golang.org" if fetch else "off")
        subprocess.run(["go","build","-p","4","-trimpath","-ldflags=-s -w","-o",CACHE/"mattermost",
                        "./cmd/mattermost"],cwd=server,check=True,env=env)
    vendor=CACHE/"vendor"
    if not vendor.is_dir():
        env=dict(os.environ,GOTOOLCHAIN="local",GOWORK="off",GOENV="off",
                 GOCACHE=str(CACHE/"worker-cache"),GOPROXY="https://proxy.golang.org" if fetch else "off")
        with tempfile.TemporaryDirectory(dir=CACHE) as t:
            stage=Path(t)/"vendor"
            subprocess.run(["go","mod","vendor","-o",stage],cwd=ROOT/"starter",env=env,check=True)
            shutil.move(stage,vendor)

def attachments():
    server=CACHE/"upstream/server"
    yield "server/LICENSE.txt",server.parent/"LICENSE.txt"
    yield "server/go.mod",server/"go.mod"
    # Hand out the relevant original server subsystems. No hidden checks or reference overlay.
    for pkg in ("channels/api4","channels/app","channels/store/sqlstore","public/model"):
        for p in sorted((server/pkg).glob("*.go")):
            if not p.name.endswith("_test.go") and p.is_file() and not p.is_symlink():
                yield "server/"+str(p.relative_to(server))+".txt",p
    for base,name in ((CACHE/"vendor","vendor/"),(ROOT/"starter","")):
        for p in sorted(base.rglob("*")):
            if p.is_file() and not p.is_symlink():
                yield name+str(p.relative_to(base)),p

def pack(dest):
    dest.mkdir(parents=True,exist_ok=False)
    files=dict(attachments())
    # Normalize a private copy once, before any protected hashes are computed.
    with tempfile.TemporaryDirectory(dir=CACHE) as tmp:
        vendor=Path(tmp)/"vendor"
        shutil.copytree(CACHE/"vendor",vendor)
        subprocess.run(["gofmt","-w",str(vendor)],check=True,timeout=90)
        payload={n:(Path(tmp)/n if n.startswith("vendor/") else p).read_bytes() for n,p in files.items()}
    with zipfile.ZipFile(dest/"starter.zip","w") as z:
        for name,path in files.items():
            info=zipfile.ZipInfo(name)
            info.external_attr=0o100644<<16
            z.writestr(info,payload[name],compress_type=zipfile.ZIP_DEFLATED)
    def counts(prefix):
        entries=[p for name,p in files.items() if name.startswith(prefix) and name.endswith((".go",".go.txt"))
                 and not name.endswith("_test.go")]
        return dict(files=len(entries),lines=sum(len(p.read_bytes().splitlines()) for p in entries))
    summary=dict(revision=REV,archive_sha256=ARCHIVE,server_sha256=digest(CACHE/"mattermost"),
                 starter_sha256=digest(dest/"starter.zip"),files=len(files),
                 original_server=counts("server/"),editable=counts(("cmd/","internal/")))
    (dest/"bundle.json").write_text(json.dumps(summary,indent=2)+"\n")
    format_check(dest/"starter.zip",summary["starter_sha256"])
    # A changed bundle cannot silently replace one used by an earlier submission.
    cache=ROOT.parents[1]/".local/bench-candidates"/ROOT.name/summary["starter_sha256"]
    cache.mkdir(parents=True,exist_ok=True)
    archive=cache/"starter.zip"
    if not archive.exists():
        shutil.copyfile(dest/"starter.zip",archive)
    if digest(archive)!=summary["starter_sha256"]:
        raise ValueError("cached starter mismatch")
    print(json.dumps(summary))

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--fetch",action="store_true")
    p.add_argument("--rebuild",action="store_true")
    p.add_argument("--out",type=Path,required=True)
    args=p.parse_args()
    setup(args.fetch,args.rebuild)
    pack(args.out)
