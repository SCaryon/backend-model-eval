"""Replay a single independent submission without a model. Every variant runs in its own offline container."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import tempfile,zipfile,hashlib,subprocess,json,argparse,shutil,os,uuid
IMAGE='golang:1.24.3-bookworm@sha256:29d97266c1d341b7424e2f5085440b74654ae0b61ecdba206bc12d6264844e21'
def test(d):
    label='triage-'+uuid.uuid4().hex[:16]
    d.chmod(0o755)
    for p in d.rglob('*'):p.chmod(0o755 if p.is_dir() else 0o644)
    def docker_args(name):
        args=['docker','run','--rm','--name',name,'--pull=never','--network','none','--user','65532:65532','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--pids-limit','160','--memory','896m','--cpus','2','--tmpfs','/tmp:rw,exec,nosuid,nodev,size=650m,mode=1777','--mount',f'type=bind,src={d},dst=/project,readonly','-w','/project']
        for s in ['HOME=/tmp','GOPROXY=off','GOSUMDB=off','GOCACHE=/tmp/cache','GOTOOLCHAIN=local','GOENV=off','GOMAXPROCS=2','GOWORK=off','CGO_ENABLED=1']:args+=['-e',s]
        return args
    build_label=label+'-build'
    try:
        b=subprocess.run([*docker_args(build_label),IMAGE,'go','build','-trimpath','-mod=vendor','-o','/dev/null','./...'],capture_output=True,text=True,timeout=190)
    except subprocess.TimeoutExpired:
        subprocess.run(['docker','rm','-f',build_label],capture_output=True,timeout=20)
        return {'passed':False,'buildFailed':[],'cases':{},'failure':'wall-timeout'}
    if b.returncode in (125,126,127,137):raise RuntimeError('docker start or resource failure '+b.stderr[:300])
    if b.returncode!=0:
        return {'passed':False,'buildFailed':['./...'],'cases':{},'failure':'compile','messages':{'_build':(b.stderr or b.stdout)[-1000:]}}
    try:
        r=subprocess.run([*docker_args(label),IMAGE,'go','test','-trimpath','-mod=vendor','-timeout=40s','-count=1','-json','./...'],capture_output=True,text=True,timeout=190)
    except subprocess.TimeoutExpired:
        subprocess.run(['docker','rm','-f',label],capture_output=True,timeout=20)
        return {'passed':False,'buildFailed':[],'cases':{},'failure':'wall-timeout'}
    if r.returncode in (125,126,127,137):raise RuntimeError('docker start or resource failure '+r.stderr[:300])
    cases={};bad=[];runtime=[];observations={};saw_json=False
    for ln in r.stdout.splitlines():
        if not ln.startswith('{'):continue
        saw_json=True
        e=json.loads(ln)
        if e.get('Action')=='output' and e.get('Output','').startswith('panic: '):runtime.append(e['Output'])
        if e.get('Action')=='output' and e.get('Test') and (e.get('Package','').endswith('/replaycheck') or e.get('Test')=='TestDeskStatement'):
            line=e.get('Output','').strip()
            if line and not line.startswith(('===','---')):observations.setdefault(e['Test'],line[:280])
        if e.get('FailedBuild') or e.get('Action')=='build-fail':bad.append(e.get('Package',e.get('ImportPath','?')))
        if 'Test' in e and e['Action'] in ['pass','fail','skip']:cases[e['Package']+'/'+e['Test']]=e['Action']
    if r.returncode not in (0,1) and not bad:
        if r.returncode==2 and not saw_json and r.stderr.strip():
            return {'passed':False,'buildFailed':['./...'],'cases':{},'failure':'compile','messages':{'_build':r.stderr[-1000:]}}
        raise RuntimeError('go test returned '+str(r.returncode)+'; check build in isolation')
    if not cases and not r.returncode:return {'passed':False,'buildFailed':[],'cases':{},'failure':'empty'}
    logs=''.join(runtime)
    failed= ('compile' if bad else 'timeout' if 'test timed out' in logs else 'panic' if runtime else 'package' if 'fail' not in cases.values() else 'assertion') if r.returncode else None
    return {'passed':r.returncode==0,'buildFailed':sorted(set(bad)),'cases':cases,'failure':failed,'messages':observations}
