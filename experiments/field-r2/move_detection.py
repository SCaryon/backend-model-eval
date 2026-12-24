"""Independent mutation score for the submitted migration tests.

Only the observer runs candidate code, in grade.container on disposable copies.
The host computes the score from observations and verified new Go test names.
"""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

GROUPS = {
    "service": ("late_delivery", "silent_recall", "lost_page", "invalid_target"),
    "migration": ("missing_delta", "lost_progress", "revived_recall", "over_budget"),
}
FAULTS = GROUPS["service"] + GROUPS["migration"]
ROUNDS = 3
LOCATION = re.compile(r"^\s*(?:.*[/\\])?([^/\\:\s]+_test\.go):(\d+):")


def parse_test_events(stdout, returncode):
    """A failed build, package crash or timeout is not an assertion."""
    statuses, locations, panics = {}, {}, set()
    for raw in stdout.splitlines():
        if not raw.startswith("{"):
            continue
        event = json.loads(raw)
        test, action = event.get("Test"), event.get("Action")
        output = event.get("Output", "")
        message = output.lstrip()
        if action == "build-fail" or event.get("FailedBuild") or message.startswith("fatal error:"):
            raise ValueError("build-or-runtime-error")
        if message.startswith("panic:"):
            # A named test can itself dereference a missing value. That is a
            # failed run with no assertion credit, not an observer outage.
            if not test or not message.startswith("panic: runtime error:"):
                raise ValueError("timeout-or-unattributed-panic")
            panics.add(event["Package"] + "/" + test)
        if not test:
            continue
        full = event["Package"] + "/" + test
        if action in ("pass", "fail", "skip"):
            statuses[full] = action
        match = LOCATION.match(output)
        if match:
            locations[full] = ":".join(match.groups())
    failed = {name for name, result in statuses.items() if result == "fail"}
    if returncode not in (0, 1) or bool(returncode) != bool(failed) or not panics <= failed:
        raise ValueError("package-error")
    return {
        "passed": sorted(name for name, result in statuses.items() if result == "pass"),
        "failed": {name: locations.get(name) for name in sorted(failed)},
        "panics": sorted(panics),
    }


def observe_service(build):
    # Appended to the trusted observer in the container, never imported from a submission.
    from __main__ import live_lab, finish_move, records
    with live_lab(build) as (directory, chat, relay, views, ops, other):
        target = ops("move", job="bad", to="north", expect=("ok", "conflict"))
        chat("send", room="r", key="1", body="first")
        chat("send", room="r", key="2", body="second")
        relay("queue", room="r", key="later", body="third")
        ops("move", job="valid", to="west")
        finish_move(ops, "alpha", "west", 1, 13)
        delivered = relay("deliver", room="r", key="later", expect=("missing", "ok"))
        chat("recall", room="r", seq=2)
        recalled = records(directory, "west", "alpha")["r", 2][2]
        page = views("list", room="r", before=2, limit=5)["items"]
        return {
            "late_delivery": delivered.get("seq") == 3 and delivered["code"] == "ok",
            "silent_recall": bool(recalled),
            "lost_page": [(x["seq"], x["body"]) for x in page] == [(1, "first")],
            "invalid_target": target["code"] == "conflict",
        }


def observe_migration(build):
    """Use fresh stores for independent, externally observable invariants."""
    from __main__ import live_lab, finish_move, records, tally, touched, Client, check
    with live_lab(build, size=130) as (directory, chat, _, _, ops, other):
        ops("move", job="out", to="west")
        before = tally(directory, "west")
        ops("tick")
        written = touched(directory, "west", before)
        if not 0 < written <= 65:
            raise ValueError("unexpected-batch")
        check(ops("status")["zone"], "east", "premature cutover")
        seq = chat("send", room="room", key="live", body="after snapshot")["seq"]
        expected = records(directory, "east", "alpha")
        check(seq, 131, "online sequence")
        finish_move(ops, "alpha", "west", 1, 16)
        actual = records(directory, "west", "alpha")
        delta = actual.get(("room", seq)) == expected["room", seq]
        if not delta:
            expected.pop(("room", seq))
        check(actual, expected, "unexpected changes at promotion")

    with live_lab(build, size=130) as (directory, _, _, _, ops, other):
        ops("move", job="restart", to="west")
        ops("tick")
        committed = records(directory, "west", "alpha")
        if not 0 < len(committed) < 130:
            raise ValueError("no-partial-copy")
        other("status")
        check(records(directory, "west", "alpha"), committed, "parallel worker is not a restart")
        other.close()
        ops.start()  # terminate the worker between batches, then reopen the same store
        check(ops("status")["zone"], "east", "restart route")
        resumed = records(directory, "west", "alpha")
        missing = committed.keys() - resumed.keys()
        if len(missing) > 1 or any(resumed[k] != v for k, v in committed.items() if k in resumed):
            raise ValueError("unexpected-copy-changes")

    with live_lab(build, size=2) as (directory, _, _, views, ops, other):
        ops("move", job="forward", to="west")
        finish_move(ops, "alpha", "west", 1, 13)
        # Use the original writer for the fixture. A faulty recall handler must
        # not masquerade as a failure to carry a tombstone back to the east.
        writer = Client(directory, "control", "chat")
        try:
            writer("recall", room="room", seq=2)
        finally:
            writer.close()
        expected = records(directory, "west", "alpha")
        check(expected["room", 2][2], 1, "missing west tombstone")
        ops("move", job="return", to="east")
        finish_move(ops, "alpha", "east", 2, 13)
        row, = views("list", room="room", before=0, limit=1)["items"]
        check(row["seq"], 2, "return position")
        hidden = row["recalled"] and row["body"] == ""
        if not hidden:
            check((row["body"], row["recalled"]), ("alpha2", False), "unexpected body")
            key, body, _, rev = expected["room", 2]
            expected["room", 2] = (key, body, 0, rev)
        check(records(directory, "east", "alpha"), expected, "return contents")

    outcomes = dict(missing_delta=delta, lost_progress=not missing,
                    revived_recall=bool(hidden), over_budget=written <= 64)
    details = dict(written=written, liveMessagePresent=delta, beforeRestart=len(committed),
                   lostOnRestart=len(missing), concurrentCopyIntact=True, recalledBodyHidden=bool(hidden))
    return outcomes, details


def copy_project(target, edits, support):
    # This private path exists only on the container tmpfs. cgo keys its build
    # cache by absolute working path. Restore a clean tree, never reuse tests.
    if target.exists():
        shutil.rmtree(target)
    shutil.copytree("/project", target)
    for edit in sorted(edits, key=lambda item: item["Offset"], reverse=True):
        path = target / edit["Path"]
        original, offset, before = path.read_bytes(), edit["Offset"], edit["Before"].encode()
        if (before and original[offset:offset+len(before)] != before
                or not before and original[offset-1:offset] != b"{"):
            raise ValueError("no-edit-site")
        path.write_bytes(original[:offset] + edit["Insert"].encode() + original[offset+len(before):])
        if edit["Insert"].startswith("defer benchFault("):
            with (path.parent / "bench_move_fault.go").open("x") as stream:
                stream.write(support)


def run_tests(work):
    # Always execute all modules: an ops end-to-end test may exercise a relay change.
    run = {"passed": [], "failed": {}, "panics": []}
    for module in ("chat", "ops", "relay", "views"):
        result = subprocess.run(["go", "test", "-json", "-trimpath", "-count=1",
                                 "-timeout=60s", "./..."], cwd=work/module, text=True,
                                capture_output=True, timeout=85)
        events = parse_test_events(result.stdout, result.returncode)
        run["passed"].extend(events["passed"])
        run["failed"].update(events["failed"])
        run["panics"].extend(events["panics"])
    return run


def measure(helper, support):
    from __main__ import LAB, ROLES, Wrong
    path = Path("/tmp/locate.go")
    path.write_text(helper)
    edits = json.loads(subprocess.check_output(["go", "run", path], timeout=65))
    work = Path("/tmp/candidate")
    results = {}
    # Build and verify each single change before running any submitted tests.
    for name in ("control", *FAULTS):
        case = results[name] = {}
        if name != "control" and name not in edits:
            case["error"] = "no-edit-site"
            continue
        try:
            changes = edits.get(name, [])
            copy_project(work, changes, support)
            binaries = LAB/"bin"/name
            binaries.mkdir(parents=True)
            for module in ROLES:
                if name != "control" and not any(edit["Path"].startswith(module+"/") for edit in changes):
                    os.link(LAB/"bin"/"control"/module, binaries/module)
                    continue
                subprocess.run(["go", "build", "-trimpath", "-o", binaries/module, "."],
                               cwd=work/module, capture_output=True, timeout=80, check=True)
            migration, case["migrationEvidence"] = observe_migration(name)
            case["observed"] = {**observe_service(name), **migration}
        except (subprocess.SubprocessError, ValueError, RuntimeError, KeyError, OSError, Wrong) as exc:
            case["error"] = type(exc).__name__
    for name, case in results.items():
        if case.get("observed") != {key: key != name for key in FAULTS}:
            case.setdefault("error", "unconfirmed-behavior")
            continue
        try:
            case["runs"] = []
            for _ in range(ROUNDS):
                copy_project(work, edits.get(name, []), support)
                applied = Path("/tmp/bench-mutation-applied")
                failed = Path("/tmp/bench-mutation-error")
                applied.unlink(missing_ok=True)
                failed.unlink(missing_ok=True)
                run = run_tests(work)
                if name in ("missing_delta", "lost_progress", "revived_recall"):
                    # A test may never take the required migration path.
                    # A failed write by the observer is instead a harness error.
                    if failed.exists():
                        raise ValueError("mutation-write-failed")
                    run["effectObserved"] = applied.is_file()
                case["runs"].append(run)
        except (subprocess.SubprocessError, ValueError, KeyError, OSError) as exc:
            case["error"] = type(exc).__name__
    return results


def summarize(evidence, eligible):
    control = evidence.get("control", {})
    normal = control.get("runs", [])
    result = dict(score=None, maxScore=100, detected=0, total=len(FAULTS), rounds=ROUNDS,
                  status="unavailable", cases={})
    if (control.get("error") or control.get("observed") != dict.fromkeys(FAULTS, True)
            or len(normal) != ROUNDS or any(run["failed"] for run in normal)):
        result["reason"] = "control-not-stable"
        return result
    passed = set.intersection(*(set(run["passed"]) for run in normal))
    if not eligible or not set(eligible) <= passed:
        result["reason"] = "new-tests-not-stable"
        return result
    allowed = {t for t in passed if any(t == root or t.startswith(root + "/") for root in eligible)}
    for key in FAULTS:
        case = evidence.get(key, {})
        runs = case.get("runs", [])
        if (case.get("error") or len(runs) != ROUNDS or
                case.get("observed") != {f: f != key for f in FAULTS}):
            result["cases"][key] = None
            continue
        signatures = [{(t, loc) for t, loc in run["failed"].items()
                       if t in allowed and loc and not run.get("panics")
                       and run.get("effectObserved", True)} for run in runs]
        common = sorted(set.intersection(*signatures))
        case["stableFailures"] = common
        result["cases"][key] = bool(common)
    result["detected"] = sum(v is True for v in result["cases"].values())
    result["groups"] = {}
    for group, keys in GROUPS.items():
        detected = sum(result["cases"][k] is True for k in keys)
        complete = all(result["cases"][k] is not None for k in keys)
        result["groups"][group] = dict(detected=detected, total=len(keys),
                                       score=100 * detected // len(keys) if complete else None)
    if None in result["cases"].values():
        result["reason"] = "incomplete-probes"
    else:
        result.update(status="measured", score=100 * result["detected"] / len(FAULTS))
    return result


def evaluate(grade, submission, eligible):
    """Recreate the submitted test tree; never chmod or edit the sealed directory."""
    here = Path(__file__).resolve().parent
    starter = grade.readzip(grade.SRC/"move.zip")
    files = dict(grade.tree(submission))
    # Match the native grader's treatment of appended documentation.
    for n in starter:
        if n.endswith(".md"):
            files[n] = starter[n]
    observer = (here.parent/"bench/wire.py").read_text()+"\n"+(here/"accept.py").read_text().split("if __name__==")[0]
    helper = (here/"move_mutations.go.txt").read_text()
    support = (here/"move_faults.go.txt").read_text()
    script = observer + "\n" + Path(__file__).read_text() + "\n"
    script += f"print(json.dumps(measure({helper!r}, {support!r})))\n"
    with tempfile.TemporaryDirectory(prefix="move-tests-") as tmp:
        tree = Path(tmp)/"project"
        grade.unpack(files, tree)
        try:
            proc = grade.container(tree, "python3 -B -I -", script, wall=600)
            if proc.returncode:
                raise ValueError("observer")
            details = json.loads(proc.stdout.splitlines()[-1])
            score = summarize(details, eligible)
        except (RuntimeError, ValueError, IndexError, KeyError, TypeError, subprocess.SubprocessError, OSError):
            score = dict(score=None, maxScore=100, status="unavailable", reason="observer-error")
            details = {}
    return score, details
