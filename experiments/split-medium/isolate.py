"""Apply the frozen split-order black-box oracle in separate offline containers.

The grading process never runs a submitted executable or Go test on the host.
Only preselected source files for ONE module and its unmodified predecessor enter
each read-only mount. No model calls, benchmark answers or deployment schedule in the mount.
"""
import json,os,sys,subprocess,tempfile,hashlib,time,shutil,itertools,select,threading,uuid
from pathlib import Path
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
WORK=ROOT/'experiments/backend-scope'
BASE=ROOT/'.local/split-medium-01'
IMAGE='golang:1.24.3-bookworm@sha256:29d97266c1d341b7424e2f5085440b74654ae0b61ecdba206bc12d6264844e21'
ENTRY=BASE/'starter'
ROLES=['orders','stock','dispatch']
load=lambda f:json.loads(f.read_text())
sha=lambda b:hashlib.sha256(b).hexdigest()
def digest(obj):return sha(json.dumps(obj,separators=(',',':'),ensure_ascii=False).encode())
def files(d):
    return {f.relative_to(d).as_posix():sha(f.read_bytes()) for f in sorted(d.rglob('*')) if f.is_file() and not f.is_symlink()}
def put(f,obj):
    temp=f.with_suffix('.tmp')
    temp.write_text(json.dumps(obj,ensure_ascii=False,indent=2)+'\n')
    temp.replace(f)
def now():return time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime())
plan=load(BASE/'plan.json')
assert sha((WORK/'judge.py').read_bytes())==plan['policy']['oracleHash']
assert files(ENTRY)==plan['policy']['source']
sys.path.insert(0,str(WORK))
os.environ['TRIAL']=str(BASE)
import judge
from make import materialize
SH=r'''
set -eu
cd /stage
go build -trimpath -buildvcs=false -o /tmp/supervisor bridge.go
cd /stage/old
go build -trimpath -buildvcs=false -o /tmp/old .
cd /stage/new
echo BUILDING_MODULE >&2
go build -trimpath -buildvcs=false -o /dev/null ./...
go build -trimpath -buildvcs=false -o /tmp/ref .
echo COMPILED >&2
cd /tmp
/tmp/supervisor
cd /stage/new
echo RUNNING_TESTS >&2
timeout 75s go test -json -trimpath -buildvcs=false -count=1 -timeout=45s ./... > /tmp/result 2>&1 || {
    head -c 2000000 /tmp/result
    exit 43
}
head -c 2000000 /tmp/result
'''
class Infra(RuntimeError):pass
class Service:
    def __init__(self,root,src,role):
        self.role=role;self.build=False;self.proc=None;self.trace=[]
        self.id='scope-'+uuid.uuid4().hex[:18]
        self.d=root/role;self.d.mkdir(mode=0o755)
        for name,dirpath in [('old',ENTRY),('new',src)]:
            dest=self.d/name
            # Blind starter content only, plus this role's actual source and data files.
            if not (dirpath/role).is_dir():raise Infra('missing '+role)
            shutil.copytree(dirpath/role,dest)
        shutil.copyfile(HERE/'bridge.go.txt',self.d/'bridge.go')
        for f in self.d.rglob('*'):
            if f.is_symlink():raise Infra('link in staged input')
            f.chmod(0o755 if f.is_dir() else 0o644)
        self.d.chmod(0o755)
        self.err=root/(role+'.log')
        self.meta={'role':role,'image':IMAGE,'network':'none','readonly':True,'legacy':files(self.d/'old'),'submitted':files(self.d/'new')}
    def launch(self):
        args=['docker','run','--rm','-i','--pull=never','--name',self.id,'--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--user','65532:65532','--cpus','2','--memory','768m','--memory-swap','768m','--pids-limit','128','--tmpfs','/tmp:rw,exec,nosuid,nodev,size=512m,mode=1777','--mount',f'type=bind,src={self.d},dst=/stage,readonly']
        for item in ['HOME=/tmp','TMPDIR=/tmp','GOENV=off','GOMAXPROCS=2','GOPROXY=off','GOSUMDB=off','GOTOOLCHAIN=local','GOCACHE=/tmp/cache','GOWORK=off','CGO_ENABLED=0']:
            args+=['-e',item]
        with self.err.open('wb') as fp:
            self.proc=subprocess.Popen([*args,IMAGE,'sh','-c',SH],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=fp)
        if not select.select([self.proc.stdout],[],[],220)[0]:raise Infra(self.role+' compile timed out')
        raw=self.proc.stdout.readline(4096)
        if not raw:
            rc=self.proc.wait(timeout=10)
            msg=self.err.read_text(errors='replace')[-3800:]
            lower=msg.lower()
            is_infra=rc in (125,126,127,137) or 'docker:' in lower or 'error response from daemon' in lower
            if 'BUILDING_MODULE' in msg and 'COMPILED' not in msg and not is_infra:
                self.meta.update(build=False,diagnostic=msg)
                return False
            raise Infra(self.role+' launch '+msg)
        if json.loads(raw)!={'ready':True}:raise Infra('unexpected bridge response')
        self.build=True
        self.meta['build']=True
        return True
    def control(self,cmd,**data):
        if not self.build:raise judge.Mismatch(self.role+' compile failed')
        self.proc.stdin.write(json.dumps({'cmd':cmd,**data}).encode()+b'\n')
        self.proc.stdin.flush()
        if not select.select([self.proc.stdout],[],[],18)[0]:raise Infra(self.role+' bridge not responding')
        line=self.proc.stdout.readline(1200000)
        if not line:raise Infra(self.role+' bridge exited '+self.err.read_text(errors='replace')[-320:])
        v=json.loads(line)
        if 'error' in v:raise judge.Mismatch(self.role+': '+v['error'])
        return v['response']
    def finish(self):
        if not self.proc:return
        try:
            if self.build:
                data,_=self.proc.communicate(timeout=122)
                logs=data.decode(errors='replace')
                if self.proc.returncode not in (0,43):raise Infra(self.role+' docker exit '+str(self.proc.returncode)+self.err.read_text(errors='replace')[-330:])
                cases={}
                test_build_failed=False
                for line in logs.splitlines():
                    try:x=json.loads(line)
                    except Exception:continue
                    if isinstance(x,dict) and (x.get('Action')=='build-fail' or x.get('FailedBuild')):
                        test_build_failed=True
                    if isinstance(x,dict) and x.get('Test') and x.get('Action') in ['pass','fail','skip']:
                        cases[x['Package']+'/'+x['Test']]=x['Action']
                self.meta.update(tests=self.proc.returncode==0,cases=cases,testBuildFailed=test_build_failed)
                if self.proc.returncode:self.meta['testDiagnostic']=logs[-2800:]
            else:self.proc.wait(timeout=10)
        finally:
            if self.proc.poll() is None:
                subprocess.run(['docker','rm','-f',self.id],capture_output=True,timeout=18)
                self.proc.kill();self.proc.wait()
def parallel(svcs,fn):
    with ThreadPoolExecutor(max_workers=3) as pool:return list(pool.map(fn,svcs.values()))
class Endpoint:
    def __init__(self,role,svc,tag,stats,trace):
        self.role,self.svc,self.tag,self.stats,self.trace=role,svc,tag,stats,trace
        self.svc.control('reset',version=tag)
    def restart(self,tag=None):
        if tag:self.tag=tag
        self.svc.control('restart',version=self.tag)
        self.stats['restarts']+=1
    def __call__(self,op,expected='ok',**fields):
        rq={'op':op,**fields}
        out=self.svc.control('send',data=rq)
        self.stats['requests']+=1
        self.trace.append(dict(role=self.role,build=self.tag,request=rq,reply=out))
        if not isinstance(out,dict):raise judge.Mismatch(self.role+'.'+op+' malformed output')
        judge.eq(out.get('code'),expected,self.role+'.'+op)
        return out
def check(svcs,case,versions,seed,name):
    st=Counter();trace=[];log=[]
    row=dict(name=name,versions=versions,seed=seed,checks=log)
    try:
        nodes={r:Endpoint(r,svcs[r],v,st,trace) for r,v in versions.items()}
        case(nodes,seed,log)
        row['pass']=True
    except (judge.Mismatch,KeyError,TypeError,StopIteration,AttributeError,ValueError) as exc:
        row.update({'pass':False,'failure':str(exc)[:512] or type(exc).__name__,'last':trace[-2:]})
    finally:
        for r in versions:
            if svcs[r].build:svcs[r].control('close')
    row.update(st)
    return row
def battery(svcs):
    for n in range(1,4):
        for role in ROLES:
            yield check(svcs,judge.dispatch_contract if role=='dispatch' else judge.receiver_contract,{role:'ref'},n,role)
        for flags in itertools.product(['old','ref'],repeat=3):
            code=''.join('0' if z=='old' else '1' for z in flags)
            yield check(svcs,judge.split_mix,dict(zip(ROLES,flags)),n,code)
def evaluate(family):
    control=family in ('ref','alt','old')
    d=BASE/family
    d.mkdir(exist_ok=True)
    output=d/'grade.json'
    data={'family':family,'start':now(),'oracle':plan['policy']['oracleHash'],'plan':digest(plan),'adapter':sha(Path(__file__).read_bytes()),'bridge':sha((HERE/'bridge.go.txt').read_bytes()),'stage':'starting','runs':[]}
    with tempfile.TemporaryDirectory(dir='/private/tmp',prefix='grading-') as root:
        root=Path(root)
        if control:
            src=root/'control'
            for r in ROLES:materialize(src/r,'split',r,family)
            manifest=load(ROOT/'output/跨项目选题/builds.json')['split'][family]
            assert all(manifest[k]==v for k,v in files(src).items())
        else:
            assert family in [m['family'] for m in plan['models']]
            attempt=load(d/'attempt.json')
            assert attempt['stage']=='sealed' and attempt['plan']==digest(plan)
            receipt=load(d/'receipt.json')
            assert attempt['receipt']==digest(receipt)
            src=d/'submission'
            assert files(src)==receipt['files']
            data['receipt']=digest(receipt)
            altered=[k for k,v in plan['policy']['source'].items() if (not k.endswith('.go') or k.endswith('_test.go')) and receipt['files'].get(k)!=v]
            data['protectedEdits']=altered
            data['confirmed']=attempt['usable']
            data['extras']=receipt['other']
        svcs={r:Service(root,src,r) for r in ROLES}
        data['stage']='building';put(output,data)
        try:
            ready=parallel(svcs,lambda z:z.launch())
            data['stage']='grading';put(output,data)
            for x in battery(svcs):
                data['runs'].append(x)
                if len(data['runs'])%11==0:put(output,data)
        finally:parallel(svcs,lambda z:z.finish())
        data['modules']={k:v.meta for k,v in svcs.items()}
        data['passed']=sum(x['pass'] for x in data['runs'])
        data['tests']=all(v.meta.get('tests') for v in svcs.values())
        data['stage']='done';data['end']=now()
        if control:
            assert data['tests'] and data['passed']==(0 if family=='old' else 33),(family,data['passed'],[r for r in data['runs'] if not r['pass']][:1])
        put(output,data)
        print(family,'done',data['passed'],'of 33','tests',data['tests'],flush=True)
if __name__=='__main__':
    for family in sys.argv[1:]:evaluate(family)
