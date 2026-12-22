"""Replay a single independent submission without a model. Every variant runs in its own offline container."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import tempfile,zipfile,hashlib,subprocess,json,argparse,shutil,os,uuid
HOME=Path(__file__).resolve().parent
if not (HOME/'starters').is_dir():HOME=HOME.parents[1]/'output/新题修订与试跑'
IMAGE='golang:1.24.3-bookworm@sha256:29d97266c1d341b7424e2f5085440b74654ae0b61ecdba206bc12d6264844e21'
ROOTS=['internal/ocpi/envelope.go','internal/ocpi/paging.go','internal/ocpi/client/client.go']
def write(p,b):
    p.parent.mkdir(exist_ok=True,parents=True)
    p.write_bytes(b)
def read(d):
    return {p.relative_to(d).as_posix():p.read_bytes() for p in d.rglob('*') if p.is_file() and not p.is_symlink() and not any(c.startswith('.') for c in p.relative_to(d).parts)}
def test(d):
    label='triage-'+uuid.uuid4().hex[:16]
    d.chmod(0o755)
    for p in d.rglob('*'):p.chmod(0o755 if p.is_dir() else 0o644)
    args=['docker','run','--rm','--name',label,'--pull=never','--network','none','--user','65532:65532','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--pids-limit','160','--memory','896m','--cpus','2','--tmpfs','/tmp:rw,exec,nosuid,nodev,size=650m,mode=1777','--mount',f'type=bind,src={d},dst=/project,readonly','-w','/project']
    for s in ['HOME=/tmp','GOPROXY=off','GOSUMDB=off','GOCACHE=/tmp/cache','GOTOOLCHAIN=local','GOENV=off','GOMAXPROCS=2','GOWORK=off','CGO_ENABLED=1']:args+=['-e',s]
    try:
        r=subprocess.run([*args,IMAGE,'go','test','-trimpath','-mod=vendor','-timeout=40s','-count=1','-json','./...'],capture_output=True,text=True,timeout=190)
    except subprocess.TimeoutExpired:
        subprocess.run(['docker','rm','-f',label],capture_output=True,timeout=20)
        return {'passed':False,'buildFailed':[],'cases':{},'failure':'wall-timeout'}
    if r.returncode not in (0,1):raise RuntimeError('container unavailable '+r.stderr[:300])
    cases={};bad=[];runtime=[]
    for ln in r.stdout.splitlines():
        if not ln.startswith('{'):continue
        e=json.loads(ln)
        if e.get('Action')=='output' and e.get('Output','').startswith('panic: '):runtime.append(e['Output'])
        if e.get('FailedBuild') or e.get('Action')=='build-fail':bad.append(e.get('Package',e.get('ImportPath','?')))
        if 'Test' in e and e['Action'] in ['pass','fail','skip']:cases[e['Package']+'/'+e['Test']]=e['Action']
    if not cases and not r.returncode:return {'passed':False,'buildFailed':[],'cases':{},'failure':'empty'}
    logs=''.join(runtime)
    failed= ('compile' if bad else 'timeout' if 'test timed out' in logs else 'panic' if runtime else 'package' if 'fail' not in cases.values() else 'assertion') if r.returncode else None
    return {'passed':r.returncode==0,'buildFailed':sorted(set(bad)),'cases':cases,'failure':failed,'log':(r.stderr[:1100]+r.stdout[-1550:]) if r.returncode else ''}
def trial(tier,source=None):
    archive=HOME/'starters'/(tier+'.zip')
    assert hashlib.sha256(archive.read_bytes()).hexdigest()==json.loads((HOME/'controls'/(tier+'.json')).read_text())['archive']
    with tempfile.TemporaryDirectory(prefix='triage-') as tmp:
        root=Path(tmp)
        with zipfile.ZipFile(archive) as z:old={n:z.read(n) for n in z.namelist()}
        for f,b in old.items():write(root/'clean'/f,b)
        subprocess.run(['git','apply',str(HOME/'repair.diff')],cwd=root/'clean',check=True)
        clean=read(root/'clean')
        if source:
            source=source.resolve()
            candidate=read(source)
            protected=[n for n,v in old.items() if (not n.endswith('.go') or n.startswith(('vendor/','cmd/statement/')) or n.endswith('_test.go')) and candidate.get(n)!=v]
            if protected:raise ValueError('contract or old tests changed: '+str(protected))
            if any(n.startswith('vendor/') and n not in old for n in candidate):raise ValueError('unexpected dependency')
            explanation='DIAGNOSIS.md' in candidate and len(candidate['DIAGNOSIS.md'].strip())>0
        else:
            candidate={**clean,'cmd/statement/incident_test.go':(HOME/'witness.go.txt').read_bytes()}
            explanation=False
        newtests={n:v for n,v in candidate.items() if n.endswith('_test.go') and n not in old}
        support={n:v for n,v in candidate.items() if 'testdata' in Path(n).parts and n not in old}
        graft={**support,**newtests}
        submitted={n:v for n,v in candidate.items() if n.endswith('.go') or n in old or n in support}
        if any(n.startswith('cmd/statement/') and n.endswith('.go') and n not in old and n not in graft for n in submitted):raise ValueError('changed replay entry')
        if any(n.startswith('internal/replaycheck/') for n in submitted):raise ValueError('reserved harness name')
        # Submission is judged against the hidden checks separately from its own tests.
        isolated={n:v for n,v in submitted.items() if n not in graft}
        checks={'repair':{**isolated,'internal/replaycheck/probe_test.go':(HOME/'probe.go.txt').read_bytes()},'submitted':submitted,'clean':{**clean,**graft},'old':{**old,**graft}}
        for i,f in enumerate(ROOTS):checks[str(i+1)]={**clean,**graft,f:old[f]}
        for k,items in checks.items():
            for n,b in items.items():write(root/k/n,b)
        with ThreadPoolExecutor(max_workers=3) as pool:
            outcomes=dict(zip(checks,pool.map(test,[root/k for k in checks])))
        issue=next((k for k in ['submitted','clean'] if not outcomes[k]['passed']),None)
        if not issue:
            issue=next((k for k in ['old','1','2','3'] if outcomes[k].get('failure') not in (None,'assertion')),None)
        def detects(r):
            if r['buildFailed'] or not outcomes['clean']['passed'] or not outcomes['submitted']['passed']:return []
            return [k for k,v in r['cases'].items() if v=='fail' and outcomes['clean']['cases'].get(k)=='pass' and outcomes['submitted']['cases'].get(k)=='pass']
        hidden=[v for k,v in outcomes['repair']['cases'].items() if '/replaycheck/' in k]
        fixed=outcomes['repair']['passed'] and len(hidden)==4 and all(x=='pass' for x in hidden)
        hits={k:detects(outcomes[k]) for k in ('old','1','2','3')}
        return dict(tier=tier,example=source is None,repair=fixed,regression=outcomes['submitted']['passed'],diagnosisFile=explanation,
                    witnessed=None if issue else sum(bool(hits[k]) for k in ('1','2','3')),unscorableAt=issue,witnesses=hits,checks=outcomes)
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('tier',choices=['S','M','L'])
    parser.add_argument('submission',type=Path,nargs='?',help='submission tree. Omit to validate the calibrated control.')
    args=parser.parse_args()
    a=trial(args.tier,args.submission)
    if not args.submission:assert a['repair'] and a['regression'] and a['witnessed']==3,a
    print(json.dumps(a,ensure_ascii=False,indent=2))
