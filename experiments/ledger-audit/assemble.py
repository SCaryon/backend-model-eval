"""Deterministically assemble starter.zip and manifest.json for ledger-audit."""
from __future__ import annotations
import hashlib, json, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
FILES = HERE / "files"
STARTER = HERE / "starter.zip"
ORACLE = HERE / "oracle_test.go.txt"
MANIFEST = HERE / "manifest.json"
FIXED_ZIP_DT = (2026, 1, 1, 0, 0, 0)

PROTECTED = [
    "go.mod",
    "TASK.md",
    "BOUNDS.md",
    "internal/audit/types.go",
    "internal/audit/smoke_test.go",
]


def sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def main() -> None:
    rels = sorted(p.relative_to(FILES).as_posix() for p in FILES.rglob("*") if p.is_file())
    with zipfile.ZipFile(STARTER, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for rel in rels:
            zi = zipfile.ZipInfo(rel, date_time=FIXED_ZIP_DT)
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = 0o644 << 16
            zf.writestr(zi, (FILES / rel).read_bytes())

    protected_hashes = {rel: sha256_bytes((FILES / rel).read_bytes()) for rel in PROTECTED}
    manifest = {
        "task": "ledger-audit",
        "goVersion": "1.24",
        "starterSha256": sha256_bytes(STARTER.read_bytes()),
        "oracleSha256": sha256_bytes(ORACLE.read_bytes()),
        "files": {rel: sha256_bytes((FILES / rel).read_bytes()) for rel in rels},
        "protected": protected_hashes,
    }
    MANIFEST.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    print("Assembled ledger-audit starter.zip:", manifest["starterSha256"])


if __name__ == "__main__":
    main()
