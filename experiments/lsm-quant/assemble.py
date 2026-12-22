"""Deterministically assemble starter.zip and manifest.json for lsm-quant."""
import hashlib, json, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
FILES_DIR = HERE / "files"

PROTECTED = [
    "TASK.md",
    "BOUNDS.md",
    "go.mod",
    "internal/engine/smoke_test.go",
]


def sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def build():
    entries: dict[str, bytes] = {
        "TASK.md": (HERE / "TASK.md").read_bytes(),
        "BOUNDS.md": (HERE / "BOUNDS.md").read_bytes(),
    }
    for p in sorted(FILES_DIR.rglob("*")):
        if p.is_file():
            entries[p.relative_to(FILES_DIR).as_posix()] = p.read_bytes()

    zip_path = HERE / "starter.zip"
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for rel in sorted(entries):
            zi = zipfile.ZipInfo(rel, date_time=(2026, 1, 1, 0, 0, 0))
            zi.external_attr = 0o644 << 16
            zf.writestr(zi, entries[rel], compress_type=zipfile.ZIP_DEFLATED)

    manifest = {
        "task": "lsm-quant",
        "module": "lsmquant.eval",
        "starterSha256": sha256_bytes(zip_path.read_bytes()),
        "oracleSha256": sha256_bytes((HERE / "oracle_test.go.txt").read_bytes()),
        "protected": {k: sha256_bytes(entries[k]) for k in PROTECTED},
        "starterFiles": {k: sha256_bytes(v) for k, v in sorted(entries.items())},
    }
    (HERE / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    print("Assembled lsm-quant starter.zip:", manifest["starterSha256"])


if __name__ == "__main__":
    build()
