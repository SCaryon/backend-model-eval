"""Build an entire submitted repository in a fresh offline container, then test its service."""
import hashlib
import importlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import uuid

from engine import ROOT, file_tree, read, sha, write
from go_checks import source_tar, IMAGE
from intake import archive_files
from registry import CANDIDATES
from ten import frozen


def runtime(spec):
    data = spec["runtime"]
    return Path(os.environ.get(data["env"],ROOT/data["default"])).resolve()


def gofmt_bin(spec):
    root = runtime(spec)
    host = root / "toolkit/host/bin/gofmt"
    return host if host.is_file() else (root / "toolkit/mac/bin/gofmt")


def builder(spec):
    value = (runtime(spec)/"builder.id").read_text().strip()
    if not re.fullmatch(r"sha256:[0-9a-f]{64}",value):
        raise ValueError("构建环境标识无效")
    return value


def verify_builder_image(image, root):
    """Verify the local builder image actually provides the frozen Go toolchain, arch and offline mods."""
    spec_path = root / "runtime-spec.json"
    if not spec_path.is_file():
        raise ValueError("缺少本地运行时规格文件 runtime-spec.json")
    expected = read(spec_path)
    cmd = [
        "docker", "run", "--rm", "--pull=never", "--network", "none",
        "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges",
        "--user=65532:65532", "--cpus=1", "--memory=256m", "--pids-limit=64",
        image, "sh", "-ec",
        'go version && go env GOARCH && test -d /opt/offline/mods && cat /opt/offline/runtime-spec.json',
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=45)
    if proc.returncode != 0:
        raise ValueError("构建镜像缺少冻结 Go 工具链或离线依赖规格: " + (proc.stderr or proc.stdout).strip()[-300:])
    lines = proc.stdout.splitlines()
    if len(lines) < 3:
        raise ValueError("构建镜像环境自检输出不完整")
    go_ver_line, actual_arch = lines[0].strip(), lines[1].strip()
    expected_ver = expected.get("goVersion")
    expected_arch = expected.get("containerArch")
    if not expected_ver or f"go{expected_ver} " not in go_ver_line:
        raise ValueError(f"构建镜像 Go 版本不符: 期望 go{expected_ver}, 实际 {go_ver_line}")
    if not expected_arch or actual_arch != expected_arch:
        raise ValueError(f"构建镜像目标架构不符: 期望 {expected_arch}, 实际 {actual_arch}")
    try:
        embedded = json.loads("\n".join(lines[2:]))
    except json.JSONDecodeError as exc:
        raise ValueError("构建镜像内 runtime-spec.json 无效") from exc
    if embedded != expected:
        raise ValueError("构建镜像内冻结规格与宿主机 runtime-spec.json 不一致")


def preflight(key, *, answering):
    spec=CANDIDATES[key]
    frozen(key)
    root = runtime(spec)
    for local_name in spec.get("runtime", {}).get("localFiles", ()):
        if not (root / local_name).exists():
            raise ValueError("缺少本地构建缓存文件 " + local_name)
    image=builder(spec)
    subprocess.run(["docker","image","inspect",image,IMAGE,spec["database"]],
                   stdout=subprocess.DEVNULL,check=True,timeout=40)
    verify_builder_image(image, root)
    if answering:
        digest=hashlib.sha256()
        with (root/"sdk.tar").open("rb") as f:
            for block in iter(lambda:f.read(1<<20),b""):
                digest.update(block)
        if digest.hexdigest()!=(root/"toolkit.sha256").read_text().strip():
            raise ValueError("离线工具链与冻结版本不符")
    return image


def changed_go_packages(src, original, directory):
    """Return sorted Go package paths relative to `directory` whose .go files were added, edited, or deleted."""
    current = file_tree(src)
    prefix = directory.strip("/") + "/" if directory and directory != "." else ""
    existing_pkg_dirs = set()
    for name in current:
        if not name.endswith(".go") or (prefix and not name.startswith(prefix)):
            continue
        rel = name[len(prefix):]
        parts = Path(rel).parts
        if "vendor" in parts or ".git" in parts:
            continue
        existing_pkg_dirs.add(Path(rel).parent.as_posix())
    pkgs = set()
    for name in sorted(current.keys() | original.keys()):
        if not name.endswith(".go") or (prefix and not name.startswith(prefix)):
            continue
        if name in current and name in original and sha(original[name]) == current[name]:
            continue
        rel = name[len(prefix):]
        parts = Path(rel).parts
        if "vendor" in parts or ".git" in parts:
            continue
        parent = Path(rel).parent.as_posix()
        # Only compile tests for packages that still retain Go files after the submission's edits.
        if parent in existing_pkg_dirs:
            pkgs.add("." if parent in ("", ".") else "./" + parent)
    return sorted(pkgs)


def build(spec,src,exe,diagnostic=None,*,changed_packages=()):
    # No mounts or host daemon socket. Each build inherits a clean copy of the
    # trusted upstream build cache. Changes are confined to its disposable layer.
    name="repo-compile-"+uuid.uuid4().hex
    require_all = bool(spec.get("requireAllPackagesBuild"))
    compile_tests = bool(spec.get("compileChangedTests")) and bool(changed_packages)
    build_targets = list(spec["buildTargets"])
    test_targets = list(changed_packages) if compile_tests else []
    cmd=["docker","run","--rm","-i","--name",name,"--pull=never","--network","none",
         "--cap-drop=ALL","--security-opt=no-new-privileges","--user=65532:65532",
         "--cpus=6","--memory=5300m","--pids-limit=850","-w","/tmp",
         builder(spec),"sh","-ec",'''
        mkdir /tmp/submission
        cd /tmp/submission
        tar --no-same-owner -xf -
        cd "$1" || exit 41
        entry=$2; target_count=$3; shift 3
        targets=""
        i=0
        while [ "$i" -lt "$target_count" ]; do
            targets="$targets $1"
            shift
            i=$((i + 1))
        done
        go build -buildvcs=false -trimpath -ldflags="-s -w" -o /tmp/answer "$entry" >&2 || exit 43
        test -f /tmp/answer || exit 43
        diagnostic=0
        # shellcheck disable=SC2086
        timeout -k 5 120 go build -buildvcs=false -trimpath -o /dev/null $targets >&2 || diagnostic=44
        if [ "$diagnostic" -eq 0 ] && [ "$#" -gt 0 ]; then
            for pkg in "$@"; do
                timeout -k 5 120 go test -buildvcs=false -trimpath -c -o /dev/null "$pkg" >&2 || { diagnostic=45; break; }
            done
        fi
        cat /tmp/answer
        exit "$diagnostic"
        ''',"compile",spec["directory"],spec["entry"],str(len(build_targets)),*build_targets,*test_targets]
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
    if proc.returncode not in (0,44,45):
        raise RuntimeError("构建容器异常，退出码 "+str(proc.returncode))
    if not proc.stdout.startswith(b"\x7fELF"):
        return False
    if diagnostic is not None:
        diagnostic.update(allPackagesBuilt=proc.returncode!=44,changedTestsBuilt=proc.returncode!=45)
        if proc.returncode==44:
            diagnostic.update(stage="extra-packages",stderr=proc.stderr[-2048:].decode("utf-8",errors="replace"))
        elif proc.returncode==45:
            diagnostic.update(stage="changed-tests",stderr=proc.stderr[-2048:].decode("utf-8",errors="replace"))
    if proc.returncode==44 and require_all:
        return False
    if proc.returncode==45 and compile_tests:
        return False
    exe.write_bytes(proc.stdout)
    exe.chmod(0o755)
    return True


def evaluate(key,dest):
    spec=CANDIDATES[key]
    if spec.get("repository") is not True:
        raise ValueError("非仓库级试题")
    preflight(key,answering=False)
    task=frozen(key)
    original=archive_files(ROOT/task["archive"],task["starterSha256"])
    submitted=dest/"submission"
    changed_pkgs=changed_go_packages(submitted,original,spec["directory"])
    checks=dict(compile=False)
    report=dict(passed=False,points=0,maximum=len(spec["groups"]),checks=checks,groups={})
    with tempfile.TemporaryDirectory(prefix="grade-repository-") as work:
        exe=Path(work)/"application"
        diagnostic={"changedPackages": changed_pkgs}
        if not build(spec,submitted,exe,diagnostic,changed_packages=changed_pkgs):
            report["diagnostics"]=diagnostic
            return report
        report["diagnostics"]=diagnostic
        checks["compile"]=True
        report["built_sha256"]=sha(exe.read_bytes())
        # Import only frozen judge code. Never add candidate paths to sys.path.
        sys.path.insert(0,str(ROOT/"experiments"/key/"judge"))
        business_diag={}
        results=importlib.import_module("business").verify(exe,submitted/spec["directory"],runtime(spec),business_diag)
        if business_diag:
            diagnostic["business"]=business_diag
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
