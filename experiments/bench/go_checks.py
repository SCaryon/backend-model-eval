"""Shared Go build, sandbox and test evidence for registered and candidate tasks."""
import io
import json
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import tarfile
import uuid
import zipfile
from delivery import missing_regressions

IMAGE = "golang:1.24.3-bookworm@sha256:29d97266c1d341b7424e2f5085440b74654ae0b61ecdba206bc12d6264844e21"


def build_command(vendor=False, *, output="/dev/null", target="./..."):
    return ["go", "build", "-trimpath", "-buildvcs=false",
            *(["-mod=vendor"] if vendor else []), "-o", output, target]


def build_script(vendor=False, *, output=None, target="."):
    commands = [build_command(vendor)]
    if output:
        commands.append(build_command(vendor, output=output, target=target))
    return " && ".join(map(shlex.join, commands))


def test_command(vendor=False, *, race=False, seconds=180, target="./...", flags=()):
    return ["go", "test", "-trimpath", "-buildvcs=false", "-count=1",
            "-timeout=%ds" % seconds, "-json", *(["-mod=vendor"] if vendor else []),
            *(["-race"] if race else []), *flags, target]


def environment(cgo=False, workers=3):
    return dict(GOPROXY="off", GOSUMDB="off", GOTOOLCHAIN="local", GOWORK="off",
                GOENV="off", GOMAXPROCS=str(workers), CGO_ENABLED=str(int(cgo)))


def sandbox(*, network="none", cpus=3, memory=1500, tmp=1000, pids=256, cgo=False, env=None):
    """The service integration lane can use its private Docker network."""
    if network in ("host", "bridge", "default", ""):
        raise ValueError("要使用隔离的容器网络")
    config = dict(environment(cgo, cpus), HOME="/tmp", TMPDIR="/tmp", GOCACHE="/tmp/cache")
    config.update(env or {})
    return ["--pull=never", "--network", network, "--read-only", "--user", "65532:65532",
            "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--cpus", str(cpus),
            "--memory", f"{memory}m", "--pids-limit", str(pids),
            "--tmpfs", f"/tmp:rw,exec,nosuid,nodev,size={tmp}m,mode=1777",
            *[arg for k, v in config.items() for arg in ("-e", f"{k}={v}")]]


def source_tar(directory):
    """Retain every regular input, including embed assets and testdata."""
    payload = io.BytesIO()
    with tarfile.open(fileobj=payload, mode="w") as tar:
        for path in sorted(directory.rglob("*")):
            rel = path.relative_to(directory)
            if ".git" in rel.parts:
                continue
            if path.is_symlink() or not (path.is_dir() or path.is_file()):
                raise ValueError("不支持的构建输入 " + str(rel))
            if path.is_file():
                body = path.read_bytes()
                item = tarfile.TarInfo(rel.as_posix())
                item.size = len(body)
                tar.addfile(item, io.BytesIO(body))
    return payload.getvalue()


def container(source, command, *, seconds=300, cgo=False, env=None, limits=None):
    name = "bench-go-" + uuid.uuid4().hex[:16]
    cmd = ["docker", "run", "--rm", "-i", "--name", name, *sandbox(cgo=cgo, env=env, **(limits or {})),
           IMAGE, "sh", "-ec", "mkdir /tmp/src; cd /tmp/src; tar xf -; " + command]
    try:
        proc = subprocess.run(cmd, input=source_tar(source), capture_output=True, timeout=seconds)
    except subprocess.TimeoutExpired:
        subprocess.run(["docker", "rm", "-f", name], capture_output=True, timeout=20)
        raise RuntimeError("Go 容器运行中断，需检查运行环境")
    if proc.returncode not in (0, 1, 2) or (proc.returncode and any(
            msg in proc.stderr.lower() for msg in (b"no space left on device", b"out of memory",
            b"error response from daemon", b"cannot connect to the docker daemon"))):
        raise RuntimeError("Go 容器异常 " + proc.stderr.decode(errors="replace")[-500:])
    return proc


def build_binary(source, target, dest, *, vendor=True, cgo=False):
    # Keep the ELF stream separate from all test output. Never execute it on the host.
    script = build_script(vendor, output="/tmp/program", target=target)
    proc = container(source, script + " && cat /tmp/program", cgo=cgo)
    proc.check_returncode()
    if not proc.stdout.startswith(b"\x7fELF"):
        raise ValueError("入口没有生成可执行文件")
    dest.write_bytes(proc.stdout)
    dest.chmod(0o755)
    return dest


def go_run(source, command, *, docker=True, cgo=False, seconds=300, env=None, limits=None):
    if docker:
        proc = container(source, shlex.join(command), seconds=seconds, cgo=cgo, env=env, limits=limits)
    else:
        # Legacy, maintainer-owned local fixtures only. Evaluation always uses Docker.
        go = os.environ.get("GO_BIN") or shutil.which("go") or "go"
        proc = subprocess.run([go, *command[1:]], cwd=source, capture_output=True, timeout=seconds,
                              env={**os.environ, **environment(cgo), **(env or {})})
    return proc.returncode, proc.stdout.decode(errors="replace"), proc.stderr.decode(errors="replace")


def parse_self_test_log(msg):
    """Only structured final events can establish a build error or a passing test."""
    cases = {}
    events = {}
    failed_build = saw_json = False
    for line in msg.splitlines():
        if not line.lstrip().startswith("{"):
            continue
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            continue
        if not isinstance(event, dict) or not isinstance(event.get("Action"), str):
            continue
        saw_json = True
        action = event["Action"]
        if action == "build-fail" or event.get("FailedBuild"):
            failed_build = True
        if event.get("Test") and action in ("pass", "fail", "skip"):
            pkg, test = event.get("Package", ""), event["Test"]
            events[pkg, test] = action
            cases[pkg + "/" + test] = action
    parents = {(pkg, name[:i]) for pkg,name in events for i,ch in enumerate(name) if ch == "/"}
    leaves = sum(value == "pass" and pair not in parents for pair,value in events.items())
    return dict(sawJson=saw_json, cases=cases, buildFailed=failed_build, passedTests=leaves,
                failedTests=sum(v == "fail" for v in cases.values()),
                hasExecutedTests=leaves > 0 and not failed_build)


def check_history(proof, starter, *, race=False, cgo=False):
    with zipfile.ZipFile(starter) as z:
        original = {name:z.read(name) for name in z.namelist()
                    if name.endswith(("_test.go","go.mod"))}
    missing = missing_regressions(original, proof["cases"], race=race,cgo=cgo)
    proof["missingRegressions"] = missing
    return not missing


def run_module(root, *, starter, docker=True, race=True, vendor=False, seconds=180, env=None, limits=None):
    build = go_run(root, build_command(vendor), docker=docker, limits=limits)
    if build[0]:
        return build, (1, "", ""), parse_self_test_log("")
    tests = go_run(root, test_command(vendor, race=race, seconds=seconds),
                   docker=docker, cgo=race, seconds=seconds+130, env=env, limits=limits)
    proof = parse_self_test_log(tests[1])
    check_history(proof,starter,race=race,cgo=race)
    return build, tests, proof
