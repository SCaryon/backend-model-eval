"""Common receipt, archive validation and protected inputs. No candidate code runs here."""
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import stat
import subprocess
import tempfile
import zipfile

from engine import file_tree, files_digest, read, sha


class InvalidDelivery(ValueError):
    """A deterministic submission defect, as opposed to a bad grading environment."""


def archive_files(path, expected):
    if sha(path.read_bytes()) != expected:
        raise RuntimeError("冻结题包摘要不一致")
    with zipfile.ZipFile(path) as archive:
        entries = {}
        for entry in archive.infolist():
            if entry.is_dir():
                continue
            name = entry.filename
            item = PurePosixPath(name)
            if (item.is_absolute() or item.as_posix() != name or ".." in item.parts
                    or "\\" in name or not item.parts or name in entries
                    or stat.S_ISLNK(entry.external_attr >> 16)):
                raise RuntimeError("题包内路径或文件类型无效")
            entries[name] = archive.read(entry)
    if not entries:
        raise RuntimeError("题包为空")
    return entries


def format_check(path, expected, *, gofmt=None):
    """Run on the exact distributed bytes, even before admission to the public bank."""
    with tempfile.TemporaryDirectory(prefix="bench-format-") as folder:
        for name, data in archive_files(path, expected).items():
            if name.endswith(".go"):
                target = Path(folder)/name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(data)
        fmt = gofmt or os.environ.get("GOFMT_BIN") or shutil.which("gofmt") or "gofmt"
        result = subprocess.run([fmt, "-l", "."], cwd=folder, timeout=90,
                                capture_output=True, text=True)
        if result.returncode or result.stdout.strip():
            raise ValueError("起始包格式化不干净\n" + result.stdout + result.stderr)


def seal(source, dest, expected=None):
    """Always preserve the original files. Do any permitted filtering in the build copy."""
    files = file_tree(source)
    if expected is not None and files != expected:
        raise ValueError("原交付摘要不符")
    shutil.copytree(source, dest, symlinks=True, ignore=shutil.ignore_patterns(".git"))
    if file_tree(dest) != files:
        raise ValueError("复制后提交内容不一致")
    return files


def verify_receipt(dest, files, snapshot):
    if read(dest/"files.json") != files or file_tree(dest/"submission") != files:
        raise ValueError("验收时交付文件发生变化")
    return dict(filesHash=files_digest(files),
                taskHash=sha(json.dumps(snapshot, sort_keys=True, separators=(",", ":")).encode()))


def check_layout(files, original, *, editable=(), ignored=(), protect_all=False):
    """A protected original wins over any artifact exception."""
    for name in sorted(original.keys() | files.keys()):
        path = PurePosixPath(name)
        if name in original and files.get(name) == sha(original[name]):
            continue
        if name not in original and (name in ignored or path.name == ".DS_Store"):
            continue
        if (path.name in {"go.mod", "go.sum", "go.work", "go.work.sum"}
                or "vendor" in path.parts or "third_party" in path.parts):
            raise InvalidDelivery("受保护的构建输入已改变 " + name)
        if protect_all and not (name.endswith(".go") and name.startswith(tuple(editable))
                                and not (name in original and name.endswith("_test.go"))):
            raise InvalidDelivery("受保护文件或交付范围违规 " + name)


def stage(source, dest, original, *, editable, ignored=(), omit=()):
    files = file_tree(source)
    check_layout(files, original, editable=editable, ignored=ignored, protect_all=True)
    for name,digest in files.items():
        if name not in original and (name in ignored or PurePosixPath(name).name == ".DS_Store"):
            continue
        if name.startswith(tuple(omit)):
            continue
        target = dest/name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source/name, target)
        if sha(target.read_bytes()) != digest:
            raise RuntimeError("构建副本与原交付不一致")
