"""Common runner for the four Go tasks. Their own graders define all scoring."""
import ast
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
from registry import CONTROLS
import zipfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
IMAGE = "golang:1.24.3-bookworm@sha256:29d97266c1d341b7424e2f5085440b74654ae0b61ecdba206bc12d6264844e21"


def task_dir(key):
    if key not in CONTROLS:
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


def files_digest(files):
    """Canonical cross-language SHA-256 of a {path: sha256} map sorted by UTF-8 path bytes."""
    ordered = sorted(((k, files[k]) for k in files), key=lambda kv: kv[0].encode("utf-8"))
    return sha(json.dumps(ordered, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))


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
