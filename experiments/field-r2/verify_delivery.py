"""Verify a migration delivery using the frozen R2 tests and append-only documentation rule."""
import argparse
import hashlib
import json
from pathlib import Path
import tempfile


def appended_docs(starter, submission):
    """Retain the original bytes and detect appended delivery notes outside the Go modules."""
    notes = {}
    for name, before in starter.items():
        if name != "README.md" and not (name.startswith("docs/") and name.endswith(".md")):
            continue
        after = submission.get(name)
        if after == before:
            continue
        if after is None or not after.startswith(before):
            raise ValueError(f"Existing documentation was removed or edited: {name}")
        extra = after[len(before):]
        if not before.endswith(b"\n") and not extra.startswith((b"\n", b"\r\n")):
            raise ValueError(f"Delivery notes must begin on a new line: {name}")
        try:
            text = extra.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise ValueError(f"Expected a text delivery note: {name}") from exc
        if b"\0" in extra or not text.strip():
            raise ValueError(f"Expected a text delivery note: {name}")
        notes[name] = {"bytes": len(extra), "sha256": hashlib.sha256(extra).hexdigest()}
    return notes


def verify_migration(source):
    import grade
    source = Path(source)
    if not source.is_dir() or source.is_symlink() or any(p.is_symlink() for p in source.rglob("*")):
        raise ValueError("A regular submission directory without links is required")
    starter = grade.readzip(grade.SRC / "move.zip")
    submitted = grade.tree(source)
    notes = appended_docs(starter, submitted)
    if not notes:
        return grade.verify("move", source)
    # Only the approved markdown files are reset in the temporary grading tree.
    with tempfile.TemporaryDirectory(prefix="move-notes-") as tmp:
        staging = Path(tmp)
        grade.unpack({**submitted, **{n: starter[n] for n in notes}}, staging)
        staged = grade.tree(staging)
        if staged.keys() != submitted.keys() or {n for n in submitted if staged[n] != submitted[n]} != set(notes):
            raise ValueError("Unexpected change in the grading copy")
        result = grade.verify("move", staging)
    result["files"] = sorted(set(result["files"]) | set(notes))
    result["appendedDeliveryNotes"] = notes
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("submission", type=Path)
    args = parser.parse_args()
    result = verify_migration(args.submission)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    raise SystemExit(0 if result["accepted"] else 1)
