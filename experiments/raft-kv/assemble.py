"""Assemble starter.zip and manifest.json for raft-kv."""
import hashlib, json, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
FILES_DIR = HERE / "files"
STARTER = HERE / "starter.zip"
MANIFEST = HERE / "manifest.json"
PROTECTED_PATHS = {
    "TASK.md",
    "BOUNDS.md",
    "go.mod",
    "internal/cluster/transport.go",
    "internal/kv/smoke_test.go",
}


def sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def assemble() -> dict:
    entries = {
        "TASK.md": (HERE / "TASK.md").read_bytes(),
        "BOUNDS.md": (HERE / "BOUNDS.md").read_bytes(),
    }
    for p in sorted(FILES_DIR.rglob("*")):
        if p.is_file():
            entries[p.relative_to(FILES_DIR).as_posix()] = p.read_bytes()

    with zipfile.ZipFile(STARTER, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for rel, raw in sorted(entries.items()):
            zi = zipfile.ZipInfo(rel, (2026, 1, 1, 0, 0, 0))
            zi.external_attr = 0o644 << 16
            zf.writestr(zi, raw, compress_type=zipfile.ZIP_DEFLATED)

    protected = {rel: sha256_bytes(entries[rel]) for rel in sorted(PROTECTED_PATHS)}
    meta = {
        "key": "raft-kv",
        "starterSha256": sha256_bytes(STARTER.read_bytes()),
        "oracleSha256": sha256_bytes((HERE / "oracle_test.go.txt").read_bytes()),
        "protected": protected,
    }
    MANIFEST.write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
    print("Assembled raft-kv starter.zip:", meta["starterSha256"])
    return meta


if __name__ == "__main__":
    assemble()
