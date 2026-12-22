"""Common runner for the four Go tasks. Their own graders define all scoring."""
import ast
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import zipfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
TASKS = {"ledger-audit": 4, "csms-ghost": 3, "lsm-quant": 4, "raft-kv": 4}
IMAGE = "golang:1.24.3-bookworm@sha256:29d97266c1d341b7424e2f5085440b74654ae0b61ecdba206bc12d6264844e21"


def task_dir(key):
    if key not in TASKS:
        raise ValueError(f"未知工单 {key}")
    return HERE.parent / key


def read(path):
    return json.loads(path.read_bytes())


def write(path, data):
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def file_tree(root):
    if not root.is_dir():
        raise ValueError(f"缺少交付目录 {root}")
    result = {}
    for f in sorted(root.rglob("*")):
        name = f.relative_to(root)
        if ".git" in name.parts:
            continue
        if f.is_symlink() or not (f.is_dir() or f.is_file()):
            raise ValueError(f"请提交普通文件，发现特殊路径 {name}")
        if f.is_file():
            result[name.as_posix()] = sha(f.read_bytes())
    return result


def fingerprint(key):
    folder = task_dir(key)
    meta = read(folder / "manifest.json")
    hashes = {f: sha((folder / f).read_bytes()) for f in
              ("starter.zip", "manifest.json", "oracle_test.go.txt", "grade.py", "sandbox.mjs")}
    if meta["starterSha256"] != hashes["starter.zip"] or meta["oracleSha256"] != hashes["oracle_test.go.txt"]:
        raise ValueError(f"{key} 起始工程或裁判与清单不符")
    if IMAGE not in (folder / "grade.py").read_text():
        raise ValueError(f"{key} 评分镜像不匹配")
    with zipfile.ZipFile(folder / "starter.zip") as z:
        if z.testzip() or len(z.namelist()) != len(set(z.namelist())):
            raise ValueError(f"{key} 起始包损坏")
        for name in z.namelist():
            if Path(name).is_absolute() or ".." in Path(name).parts or "\\" in name:
                raise ValueError("起始包内路径不合法")
        for name, value in meta["protected"].items():
            if sha(z.read(name)) != value:
                raise ValueError(f"{key} 保护文件不匹配 {name}")
        for name in ("TASK.md", "BOUNDS.md"):
            src = folder / name if (folder / name).exists() else folder / "files" / name
            if z.read(name) != src.read_bytes():
                raise ValueError(f"{key} 工作区的 {name} 与发题包不符")
    return hashes


def docker_ready():
    # Verify the pinned image locally, without a registry pull.
    return subprocess.check_output(
        ["docker", "run", "--rm", "--pull=never", "--network", "none",
         "--read-only", "--user", "65532:65532", IMAGE, "go", "version"],
        timeout=60, text=True).strip()


def check_system():
    go = os.environ.get("GO_BIN") or shutil.which("go")
    if not go:
        raise RuntimeError("找不到 Go，请将 go 加入 PATH 或设置 GO_BIN")
    version = subprocess.check_output([go, "version"], text=True, timeout=15).strip()
    return {"go": version, "dockerGo": docker_ready(), "image": IMAGE}


def reference(key, work):
    """Materialise maintained controls outside the original task and the model launch path."""
    folder = task_dir(key)
    with zipfile.ZipFile(folder / "starter.zip") as z:
        z.extractall(work)
    def literal(name):
        tree = ast.parse((folder / "test_harness.py").read_text())
        return next(ast.literal_eval(n.value) for n in tree.body
                    if isinstance(n, ast.Assign) and isinstance(n.targets[0], ast.Name)
                    and n.targets[0].id == name)
    if key == "raft-kv":
        for name in ("client", "server", "raft"):
            pkg = "raft" if name == "raft" else "kv"
            src = folder / "testdata/reference" / (name + ".go.txt")
            (work / "internal" / pkg / (name + ".go")).write_bytes(src.read_bytes())
    elif key == "csms-ghost":
        with zipfile.ZipFile(HERE.parent / "csms-parking/starter.zip") as z:
            for filename in literal("PATCHED_FILES"):
                (work / filename).write_bytes(z.read(filename))
    elif key == "ledger-audit":
        (work / "internal/audit/auditor.go").write_text(literal("REF_AUDITOR_GO"))
    else:
        (work / "internal/engine/engine.go").write_text(literal("TRUE_LSM_REF_GO"))


def judge(key, dest, frozen):
    """Score sealed files. An unavailable judge is not a zero score."""
    folder = task_dir(key)
    submission = dest / "submission"
    if fingerprint(key) != frozen or file_tree(submission) != read(dest / "files.json"):
        raise ValueError("封存后工单或交付文件发生变化")
    path = dest / "grade.json"
    if path.exists():
        raise FileExistsError(path)
    proc = subprocess.run(
        [sys.executable, "-B", "-I", str(folder / "grade.py"), str(submission),
         "--docker", "--out", str(path)], cwd=folder, capture_output=True, text=True, timeout=1200)
    if not path.is_file() or proc.returncode not in (0, 1):
        raise RuntimeError("评分程序异常退出 " + proc.stderr[-600:])
    report = read(path)
    if proc.returncode != int(not report["passed"]):
        raise ValueError("裁判退出状态与评分不一致")
    errors = [v for k, v in report.get("diagnostics", {}).items() if k.endswith("Stderr") and v]
    if any("docker:" in e.lower() or "error response from daemon" in e.lower() for e in errors):
        raise RuntimeError("Docker 运行异常 " + " ".join(errors)[-450:])
    if not report["passed"]:
        docker_ready()
    if fingerprint(key) != frozen or file_tree(submission) != read(dest / "files.json"):
        raise ValueError("验收时工单或交付文件发生变化")
    points = report.get("level", report.get("tier"))
    if type(points) is not int or not 0 <= points <= TASKS[key]:
        raise ValueError("裁判未返回有效档位")
    return {"status": "AC" if report["passed"] else "FAIL", "points": points,
            "failed": [name for name, ok in report["checks"].items() if not ok],
            "benchmark": report.get("benchmark")}
