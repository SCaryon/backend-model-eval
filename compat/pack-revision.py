"""Create the v1.2.0 download assets from the two checked inventories."""
from hashlib import sha256
from pathlib import Path
from subprocess import run
from zipfile import ZipFile, ZIP_DEFLATED

version = "v1.2.0"
reports = Path("reports/effort-102")
assets = Path(".local/github-" + version) / "assets"
root = "backend-model-eval-" + version
files = {}
for kind, name in [("check", "sha256.txt"), ("evidence", "evidence.sha256")]:
    run(["node", "compat/seal.mjs", kind], check=True)
    for entry in (reports / name).read_text(encoding="utf-8").splitlines():
        digest, f = entry.split("  ", 1)
        if f in files or not f or Path(f).is_absolute() or ".." in Path(f).parts:
            raise ValueError(f)
        files[f] = digest
manifest = reports / "sha256.txt"
files[str(manifest)] = sha256(manifest.read_bytes()).hexdigest()


def read(name):
    data = Path(name).read_bytes()
    if sha256(data).hexdigest() != files[name]:
        raise ValueError("File changed while packaging " + name)
    return data


# Package only the named project files. Credentials, temporary workspaces and tool binaries are excluded.
assets.mkdir(parents=True, exist_ok=True)
archive = assets / (root + ".zip")
with ZipFile(archive, "x", compression=ZIP_DEFLATED, compresslevel=7) as z:
    for name in sorted(files):
        z.writestr(root + "/" + name, read(name))
with ZipFile(archive) as z:
    if len(z.namelist()) != len(files):
        raise ValueError("Unexpected number of entries")
    for name, expected in files.items():
        if sha256(z.read(root + "/" + name)).hexdigest() != expected:
            raise ValueError("ZIP mismatch " + name)
outputs = [archive]
for filename, path in [
    ("dashboard-" + version + ".html", reports / "index.html"),
    ("comparison-" + version + ".csv", reports / "comparison.csv"),
    ("benchmark-" + version + ".pdf", Path("output/pdf/后端模型评测-" + version + ".pdf")),
]:
    asset = assets / filename
    with asset.open("xb") as f:
        f.write(read(str(path)))
    outputs.append(asset)
with (assets / "SHA256SUMS.txt").open("x", encoding="utf-8") as sums:
    for path in outputs:
        sums.write(sha256(path.read_bytes()).hexdigest() + "  " + path.name + "\n")
        print(path, path.stat().st_size, "bytes")
print(len(files), "verified ZIP members")
