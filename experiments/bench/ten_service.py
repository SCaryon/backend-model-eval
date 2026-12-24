"""Run the frozen contest gates on sealed submissions only. No model access."""
import contextlib, fcntl, json, subprocess, sys, zipfile
from go_checks import parse_self_test_log
from delivery import new_passed_tests, text_body
from pathlib import Path
from engine import ROOT, read, write

key, directory = sys.argv[1:]
d = Path(directory)
if key != "coupon-chaos":
    raise ValueError(f"未知服务工单 {key}")
src = ROOT / "experiments" / key
sys.path.insert(0, str(src))
import build
build.work.mkdir(parents=True, exist_ok=True)
stages = build.PHASES
submission = d / 'submission'
checks = {}
gates = {}
audit = []
diagnostics = {}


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
    if dest.exists():
        raise FileExistsError("拒绝复用旧阶段产物 " + name)
    print('begin', name, flush=True)
    if name == 'self':
        with (d / 'test.log').open('w') as out:
            p = subprocess.run([sys.executable, '-B', 'dev.py', str(submission)], stdout=out, stderr=subprocess.STDOUT, cwd=src, timeout=430)
        msg = (d / 'test.log').read_text(errors='replace')
        # dev.py reserves 10/11/12 for a failed, timed-out or OOM-killed
        # test inside the candidate container. Other exits are infrastructure.
        if p.returncode not in (0, 10, 11, 12):
            raise RuntimeError('dev.py execution error')
        parsed = parse_self_test_log(msg)
        if p.returncode:
            parsed['testFailure'] = {10:'failed', 11:'timeout', 12:'memory'}[p.returncode]
        with zipfile.ZipFile(build.starter) as archive:
            starter = {n:archive.read(n) for n in archive.namelist()
                       if n == 'go.mod' or n.endswith('_test.go')}
        passed = new_passed_tests(submission, starter, parsed.pop('cases'), race=True, cgo=True)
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


if any((d / n).exists() for n in ("binary", "self.json", *(k+".json" for k in stages))):
    raise FileExistsError("拒绝复用旧服务构建或验收结果")
try:
    binary = build.build(submission)
    (d / 'binary').write_text(str(binary))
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
