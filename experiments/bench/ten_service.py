"""Run the frozen contest gates on sealed submissions only. No model access."""
import contextlib, fcntl, json, subprocess, sys, zipfile
from delivery import new_passed_tests, text_body
from pathlib import Path
from engine import ROOT, read, write

key, directory = sys.argv[1:]
d = Path(directory)
src = Path('experiments', {'coupon-chaos': 'coupon-chaos', 'takeout': 'takeout-v2'}[key]).resolve()
sys.path.insert(0, str(src))
import build
build.work.mkdir(parents=True, exist_ok=True)
stages = ['basic', 'chaos', 'performance'] if key == 'coupon-chaos' else ['basic', 'late', 'takeover', 'performance']
submission = d / 'submission'
checks = {}
gates = {}
audit = []
diagnostics = {}


def parse_self_test_log(msg: str) -> dict:
    """Parse `go test -json` output (with plain-text fallback) to detect compile errors and real executed leaf tests."""
    test_status = {}
    build_failed = False
    saw_json = False
    for line in msg.splitlines():
        s = line.strip()
        if not s.startswith('{'):
            continue
        try:
            ev = json.loads(s)
        except json.JSONDecodeError:
            continue
        if not isinstance(ev, dict):
            continue
        saw_json = True
        act = ev.get('Action')
        if act == 'build-fail' or ev.get('FailedBuild'):
            build_failed = True
        tst = ev.get('Test')
        pkg = ev.get('Package', '')
        if tst and act in ('pass', 'fail', 'skip'):
            test_status[f'{pkg}/{tst}'] = act
    if not saw_json:
        if '[build failed]' in msg or 'build failed' in msg:
            build_failed = True
    all_tests = tuple(test_status)
    passed_leaves = [
        name for name, status in test_status.items()
        if status == 'pass' and not any(other.startswith(name + '/') for other in all_tests)
    ]
    failed_tests = [name for name, status in test_status.items() if status == 'fail']
    has_executed = (not build_failed) and (
        len(passed_leaves) > 0 if saw_json else (
            '[no tests to run]' not in msg and '[no test files]' not in msg and 'PASS' in msg
        )
    )
    return {
        'sawJson': saw_json,
        'cases': test_status,
        'buildFailed': build_failed,
        'passedTests': len(passed_leaves),
        'failedTests': len(failed_tests),
        'hasExecutedTests': has_executed,
    }


def finish():
    result = dict(
        passed=all(checks.values()) and not audit,
        points=sum(gates.values()),
        maximum=len(stages) + 1,
        checks=checks,
        audit={'violations': audit},
        diagnostics=diagnostics,
        phases=gates,
    )
    write(d / 'native.json', result)
    print('end', gates, flush=True)
    sys.exit(0)


def rejected(reason, check='build'):
    print('build rejected', reason)
    checks[check] = False
    diagnostics[check] = reason
    finish()


def phase(name):
    dest = d / (name + '.json')
    if not dest.exists():
        print('begin', name, flush=True)
        if name == 'self':
            with (d / 'test.log').open('w') as out:
                p = subprocess.run([sys.executable, '-B', 'dev.py', str(submission)], stdout=out, stderr=subprocess.STDOUT, cwd=src, timeout=430)
            msg = (d / 'test.log').read_text(errors='replace')
            # dev.py reserves 10/11/12 for a failed, timed-out or OOM-killed
            # test inside the candidate container. Other exits are infrastructure.
            if p.returncode not in (0, 10, 11, 12) or 'Error response from daemon' in msg:
                raise RuntimeError('dev.py execution error')
            parsed = parse_self_test_log(msg)
            if p.returncode:
                parsed['testFailure'] = {10:'failed', 11:'timeout', 12:'memory'}[p.returncode]
            with zipfile.ZipFile(build.starter) as archive:
                starter = {n:archive.read(n) for n in archive.namelist()
                           if n == 'go.mod' or n.endswith('_test.go')}
            passed = new_passed_tests(submission, starter, parsed.pop('cases'))
            parsed['passedNewTests'] = passed
            compile_ok = not parsed['buildFailed']
            ran_tests = compile_ok and parsed['hasExecutedTests'] and bool(passed)
            parsed['hasExecutedTests'] = ran_tests
            write(dest, {
                'checks': {
                    'compile': compile_ok,
                    'executed': ran_tests,
                    'race': p.returncode == 0 and compile_ok and ran_tests,
                },
                'metrics': parsed,
                'code': p.returncode,
            })
        else:
            with (ROOT / '.local/bench-performance.lock').open('a') if name == 'performance' else contextlib.nullcontext() as lock:
                if lock:
                    fcntl.flock(lock, fcntl.LOCK_EX)
                result = build.trial('candidate', name, binary)
                write(dest, result)
    result = read(dest)
    if not result['checks']:
        raise RuntimeError('empty phase ' + name)
    if result.get('interrupted'):
        review = d / ('review-' + name) / 'evidence.json'
        if not review.exists():
            raise RuntimeError('phase interrupted ' + name)
        report = read(review)
        assert report['original'] == report['review'] == result and result['checks']['phaseComplete'] is False
        assert len(report['runs']) == 2 and all('AssertionError' in item['basicTrace'] for item in report['runs'])
        diagnostics['review.' + name] = report
    assert all(isinstance(x, bool) for x in result['checks'].values()), name
    if name == 'self':
        if result['checks'].get('compile') is False:
            checks['compile'] = False
        if result['checks'].get('executed') is False:
            checks['tests'] = False
        checks['self.race'] = bool(result['checks'].get('race'))
        gates['self'] = checks['self.race'] and checks.get('compile', True)
        diagnostics['self'] = result.get('metrics', {})
    else:
        # A failed business prerequisite is a verdict, unlike loss of the driver.
        # Do not award log-only credit for a stage that never exercised the API.
        if result.get('metrics', {}).get('failedPrerequisite'):
            assert result['checks'].get('phaseComplete') is False
        for n, v in result['checks'].items():
            checks[name + '.' + n] = v
        gates[name] = all(result['checks'].values())
        diagnostics[name] = result.get('metrics', {})
    print('done', name, gates[name], flush=True)


try:
    if not (d / 'binary').exists():
        binary = build.build(submission)
        (d / 'binary').write_text(str(binary))
    else:
        binary = Path((d / 'binary').read_text())
except subprocess.CalledProcessError as exc:
    if exc.returncode in (1, 2):
        rejected('离线编译失败')
    raise
except (ValueError, FileNotFoundError) as exc:
    if isinstance(exc, FileNotFoundError) and not str(exc.filename).startswith(str(submission) + '/'):
        raise
    audit.append(str(exc).replace(str(submission) + '/', '')[:160])
    rejected('交付检查未通过', 'protected')

checks['build'] = True
checks['compile'] = True
checks['README'] = (submission / 'README.md').is_file() and text_body((submission / 'README.md').read_bytes())
checks['tests'] = any('vendor' not in p.relative_to(submission).parts for p in submission.rglob('*_test.go'))
for step in [*stages[:-1], 'self', 'performance']:
    phase(step)
gates['self'] &= checks['README'] and checks['tests'] and checks['compile']
finish()
