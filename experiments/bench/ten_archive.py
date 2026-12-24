"""Apply the native split and migration judges to the new sealed receipts."""
import sys,types,zipfile,tempfile,hashlib
from pathlib import Path
from engine import HERE, read, write
from delivery import evidence, missing_regressions


def split_protection(manifest, files, starter, submission):
    """The split task requests acceptance notes. Only the root README can be extended."""
    altered = [k for k,v in manifest.items()
               if (not k.endswith('.go') or k.endswith('_test.go')) and files.get(k)!=v]
    notes = {}
    name = 'README.md'
    if name in altered and name in files:
        sys.path.insert(0, str(HERE.parent/'field-r2'))
        try:
            from verify_delivery import appended_docs
        finally:
            sys.path.pop(0)
        before = (starter/name).read_bytes()
        after = (submission/name).read_bytes()
        try:
            notes = appended_docs({name:before}, {name:after})
        except ValueError:
            pass  # Deletions, edits and non-text additions remain violations.
        if name in notes:
            altered.remove(name)
    return altered, notes


def finish(accepted,n,m,checks,info,blocked,*,cases=None,notes=(),measure=None):
    if cases is not None and not blocked and checks.get("compile", True):
        with zipfile.ZipFile(task["archive"]) as z:
            starter = {name: z.read(name) for name in z.namelist() if not name.endswith("/")}
        missing = missing_regressions(starter,cases,cgo=key=="move")
        if missing:
            accepted=False
            info["missingRegressions"]=missing
            for case in missing:
                module = next((name.split("/")[0] for name,raw in starter.items()
                               if name.endswith("/go.mod") and case.startswith(raw.decode().split()[1]+"/")),None)
                checks[module+".tests" if key=="split" and module else "regression"]=False
        proof = evidence(src, starter, cases, notes, cgo=key=="move")
        info["delivery"] = proof
        checks["delivery.tests"] = bool(proof["passedNewTests"])
        checks["delivery.notes"] = bool(proof["notes"])
        accepted = accepted and checks["delivery.tests"] and checks["delivery.notes"]
    assert accepted==bool(all(checks.values()) and not blocked),(accepted,checks,blocked)
    report=dict(passed=accepted,points=n,maximum=m,checks=checks,diagnostics=info,audit=dict(violations=blocked))
    if accepted and measure is not None:
        summary,details=measure(info['delivery']['passedNewTests'])
        report['testDetection']=summary
        write(d/'detection.json',dict(summary=summary,observations=details))
    write(d/'native.json',report)
    print(key,accepted,n,m,flush=True)
def split():
    # Use this run's manifest and extracted starter. The historical singleton
    # path in isolate.py points to an older oracle unrelated to this run.
    f=Path('experiments/split-medium/isolate.py').resolve()
    orig=f.read_text()
    assert orig.count("BASE=ROOT/'.local/split-medium-01'")==1
    with tempfile.TemporaryDirectory(prefix='sealed-split-') as tmp:
        workspace=Path(tmp)
        with zipfile.ZipFile(task['archive']) as z:
            assert not any(n.startswith('/') or '..' in Path(n).parts for n in z.namelist())
            z.extractall(workspace/'starter')
            manifest={n:hashlib.sha256(z.read(n)).hexdigest() for n in z.namelist() if not n.endswith('/')}
        write(workspace/'plan.json',dict(policy=dict(source=manifest,oracleHash=task['judges']['experiments/backend-scope/judge.py'])))
        iso=types.ModuleType('bench_split')
        iso.__file__=str(f)
        exec(compile(orig.replace("BASE=ROOT/'.local/split-medium-01'","BASE=Path("+repr(tmp)+")"),str(f),'exec'),iso.__dict__)
        files=iso.files(src)
        assert files==read(d/'files.json')
        altered,notes=split_protection(manifest,files,workspace/'starter',src)
        if not all((src/r).is_dir() for r in iso.ROLES):
            finish(False,0,33,{'modules':False},{},altered)
            return
        svcs={r:iso.Service(workspace,src,r) for r in iso.ROLES}
        try:
            iso.parallel(svcs,lambda z:z.launch())
            runs=list(iso.battery(svcs))
        finally:iso.parallel(svcs,lambda z:z.finish())
        assert len(runs)==33
        ch={str(r['seed'])+'.'+r['name']:r['pass'] for r in runs}
        assert len(ch)==33
        ch.update({k+'.tests':bool(s.meta.get('tests')) for k,s in svcs.items()})
        build_failed=[k for k,s in svcs.items() if not s.build or s.meta.get('testBuildFailed')]
        ch['compile']=not build_failed
        ch['protected']=not altered
        write(d/'split.json',dict(modules={k:s.meta for k,s in svcs.items()},runs=runs,appendedDeliveryNotes=notes))
        finish(all(ch.values()),sum(x['pass'] for x in runs),33,ch,
               dict(failures=[x for x in runs if not x['pass']],buildFailed=build_failed,appendedDeliveryNotes=notes),altered,
               cases={name:status for svc in svcs.values() for name,status in svc.meta.get("cases",{}).items()},
               notes=notes)
def move():
    sys.path.insert(0,str(Path('experiments/field-r2').resolve()))
    import grade
    import move_detection
    from verify_delivery import verify_migration
    # Point the unchanged verifier at the official starter and catalog.
    grade.SRC=Path(task['archive']).resolve().parent
    grade.OUT=grade.SRC.parent
    try:
        g=verify_migration(src)
    except ValueError as e:
        if not str(e).startswith(('protected inputs changed', 'Existing documentation',
                                   'Delivery notes', 'Expected a text delivery note')):
            raise
        finish(False,0,6,{'protected':False},{},[str(e)])
        return
    write(d/'migration.json',g)
    b=g['checks']['repair']
    sub=g['checks'].get('submitted') or {}
    profiles=b['profiles']
    compile_failed=b.get('failure')=='compile' or sub.get('failure')=='compile' or not profiles
    ch={'compile':not compile_failed,'legacy':b.get('legacy',False),'regression':g['regression']}
    cases={'messages.'+str(n):row['pass'] for n,row in zip((517,2049,8193),profiles)}
    if not compile_failed:
        if len(profiles)!=3:
            raise ValueError("在线迁移缺少规模验收")
        for name in ('tenant','busy','restart'):
            cases['continuity.'+name]=b['continuity'][name]['pass']
    ch.update(cases)
    finish(g['accepted'] and not compile_failed,sum(cases.values()),6,ch,g,[],
           cases=sub.get("cases",{}),notes=g.get("appendedDeliveryNotes",{}),
           measure=lambda eligible:move_detection.evaluate(grade,src,eligible))

if __name__ == '__main__':
    key, directory = sys.argv[1:]
    d = Path(directory)
    task = read(HERE/'ten_tasks.json')[key]
    src=d/'submission'
    assert not any(f.is_symlink() for f in src.rglob('*'))
    {'split':split,'move':move}[key]()
