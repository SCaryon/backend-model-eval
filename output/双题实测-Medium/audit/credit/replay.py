"""Replay archived Go submissions under the corrected OCPI rules in offline Docker."""
import argparse
import concurrent.futures
import hashlib
import json
import sys
import tempfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPORT = HERE.parents[1]
TASK = REPORT / 'experiments/csms-parking'
if not TASK.is_dir():
    TASK = REPORT.parents[1] / 'experiments/csms-parking'
sys.path.insert(0, str(TASK))
import grade


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read(path):
    return json.loads(path.read_text())


def replay(key):
    src = REPORT / "csms-parking" / key
    meta = read(src / "source.json")
    patch = src / "changes.zip"
    if meta['deleted'] or digest(patch.read_bytes()) != meta['archiveSha256']:
        raise ValueError(f"unexpected patch for {key}")
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        with zipfile.ZipFile(TASK / 'starter.zip') as z:
            z.extractall(work)
        with zipfile.ZipFile(patch) as z:
            if sorted(z.namelist()) != sorted(meta['sha256']):
                raise ValueError(f"unexpected file list for {key}")
            for name, value in meta['sha256'].items():
                if not name.startswith('internal/') or '..' in Path(name).parts or digest(z.read(name)) != value:
                    raise ValueError(f"unexpected patch entry for {key}")
            z.extractall(work)
        tree = {p.relative_to(work).as_posix(): digest(p.read_bytes()) for p in work.rglob('*') if p.is_file()}
        # Only BOUNDS.md changed since the submission. Check every other byte
        # against the frozen receipt, including original and newly written tests.
        tree["BOUNDS.md"] = frozen["originalBounds"]
        fingerprint = digest(json.dumps(tree, sort_keys=True).encode())
        if fingerprint != frozen['submissions'][key]:
            raise ValueError(f"tree mismatch for {key}")
        result = grade.grade(str(work), use_docker=True, race=True)
        if not all(result["checks"].get(name) for name in ("L0.compliance", "L0.legacyAndSelfTests")):
            raise RuntimeError(f"submission check failed for {key}: {result}")
        if result["oracleExitCode"] not in (0, 1) or result["diagnostics"]["oracleStderr"]:
            raise RuntimeError(f"oracle execution failed for {key}: {result}")
        failed = {name for name in grade.ORACLE_TESTS if not result['checks'][name]}
        if failed != set(result["diagnostics"]["oracleFailures"]) or result['passed'] != (not failed):
            raise RuntimeError(f"missing test evidence for {key}: {result}")
        print(key, len(grade.ORACLE_TESTS)-len(failed), sorted(failed), flush=True)
        return key, result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    frozen = read(HERE / 'inputs.json')
    for name, fingerprint in frozen['grader'].items():
        if digest((TASK / name).read_bytes()) != fingerprint:
            raise ValueError(f"grader file changed: {name}")
    if args.out.exists():
        raise FileExistsError(args.out)
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        reports = dict(pool.map(replay, frozen["submissions"]))
    with args.out.open('x') as dst:
        json.dump(reports, dst, ensure_ascii=False, indent=2)
        dst.write('\n')
