"""Rebuild one sealed submission at a time and inspect it in offline Docker."""
from pathlib import Path
import argparse
import hashlib
import json
import sys
import tempfile
import zipfile

BASE = Path(__file__).resolve().parent
TASK = BASE / "experiments/csms-parking"
if not TASK.is_dir():
    TASK = BASE.parents[1] / "experiments/csms-parking"


def read(f):
    return json.loads(f.read_bytes())


def digest(content):
    return hashlib.sha256(content).hexdigest()


def run(key):
    plan = read(BASE / "audit" / ("supplement.json" if key == "helium2" else "plan.json"))
    if key not in {m[-1] for m in plan["models"]}:
        raise ValueError("unknown entry")
    for path, h in plan["files"].items():
        if path.startswith("experiments/csms-parking/"):
            if digest((TASK / Path(path).name).read_bytes()) != h:
                raise ValueError(f"task file changed: {path}")
    sys.path.insert(0, str(TASK))
    import grade

    record = BASE / key
    attempt = read(record / "attempt.json")
    if not attempt["usable"]:
        raise ValueError("excluded run has no valid submission")
    meta = read(record / "source.json")
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        with zipfile.ZipFile(TASK / "starter.zip") as z:
            z.extractall(work)
        for name in meta["deleted"]:
            p = work / name
            if not p.resolve().is_relative_to(work.resolve()):
                raise ValueError("invalid deletion entry")
            p.unlink()
        if meta["sha256"]:
            patch = record / "changes.zip"
            if digest(patch.read_bytes()) != meta["archiveSha256"]:
                raise ValueError("incorrect patch hash")
            with zipfile.ZipFile(patch) as z:
                if sorted(z.namelist()) != sorted(meta["sha256"]):
                    raise ValueError("incorrect patch file list")
                for n, h in meta["sha256"].items():
                    if not (work / n).resolve().is_relative_to(work.resolve()) or digest(z.read(n)) != h:
                        raise ValueError(f"unexpected patch data: {n}")
                z.extractall(work)
        tree = {p.relative_to(work).as_posix(): digest(p.read_bytes()) for p in work.rglob("*") if p.is_file()}
        if digest(json.dumps(tree, sort_keys=True).encode()) != meta["treeSha256"]:
            raise ValueError("tree mismatch")
        result = grade.grade(str(work), use_docker=True, race=True)
        original = read(record / "parking.json")
        keys = ("compliant", "passed", "checks", "oracleExitCode", "legacyFailedPackages")
        if result["compliant"] and result.get("oracleExitCode") not in (0, 1):
            raise RuntimeError("Docker or test runner failed")
        return dict(entry=key, treeSha256=meta["treeSha256"],
                    matches=all(result.get(n) == original.get(n) for n in keys),
                    result=result)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("entry")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if args.out.exists():
        raise FileExistsError(args.out)
    record = run(args.entry)
    with args.out.open("x") as dst:
        json.dump(record, dst, indent=2, ensure_ascii=False)
        dst.write("\n")
    print(args.entry, "matched", record["matches"], "passed", record["result"]["passed"])
