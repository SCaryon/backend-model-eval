"""Package only the independently verified, portable report and offline evidence."""
import hashlib
from pathlib import Path
import subprocess
import zipfile

manifest = Path("reports/effort-101/sha256.txt")
archive = Path("output/后端模型多档实测-完整包.zip")
subprocess.run(["node", "compat/manifest.mjs", "check"], check=True)
members = {}
for line in manifest.read_text(encoding="utf-8").splitlines():
    signature, name = line.split("  ", maxsplit=1)
    if name in members or name.startswith("/") or ".." in Path(name).parts:
        raise RuntimeError("Unexpected manifest entry")
    members[name] = signature
members[str(manifest)] = hashlib.sha256(manifest.read_bytes()).hexdigest()
folder = "后端模型多档实测/"
with zipfile.ZipFile(archive, "x", compression=zipfile.ZIP_DEFLATED, compresslevel=7) as output:
    for file in members:
        output.write(file, folder + file)
with zipfile.ZipFile(archive) as result:
    if result.testzip() is not None or len(result.namelist()) != len(members):
        raise RuntimeError("Compressed data verification failed")
    for file, sha in members.items():
        if hashlib.sha256(result.read(folder + file)).hexdigest() != sha:
            raise RuntimeError("Member mismatch " + file)
print(len(members), "verified entries;", archive.stat().st_size, "bytes")
print(archive, hashlib.sha256(archive.read_bytes()).hexdigest())
