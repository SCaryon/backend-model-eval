"""One calibrated incident, three natural package closures. Offline only."""
from pathlib import Path
import os,sys,hashlib,shutil,json,subprocess,tempfile,zipfile,difflib,collections,re,itertools
from concurrent.futures import ThreadPoolExecutor
HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
LAB=Path(os.environ['LAB'])
SRC=ROOT/'.local/real19/source/ord4/before'
OUT=ROOT/'output/仓库定位排查'
OUT.mkdir(exist_ok=True,parents=True)
MOD='github.com/wolffseb/cli-cpms'
tiers={
 'S':('ocpi','ocpi/client','ocpi/fault'),
 'M':('ocpi/sessions','ocpi/locations','ocpi/push','ocpi/credentials','state','config','core'),
 'L':('ocpi/cdrs','ocpi/tokens','ocpi/commands','control','control/socket','ocpp','ocpp/v16','ocpp/ocppj','ocpp/csms','simulator','buildinfo')
}
faults=[
 ('internal/ocpi/envelope.go','return t, nil\n\t}\n\treturn time.ParseInLocation','return t.UTC().Truncate(time.Second), nil\n\t}\n\treturn time.ParseInLocation'),
 ('internal/ocpi/paging.go','\n\t}\n\tif p.RawTo != "" {','\n\t} else if p.RawTo != "" {'),
 ('internal/ocpi/client/client.go','if httpStatus < 200 || httpStatus > 299 || code != ocpi.StatusSuccess {','if httpStatus < 200 || httpStatus > 299 {')]
def sha(b):return hashlib.sha256(b).hexdigest()
def put(p,v):
    p.parent.mkdir(parents=True,exist_ok=True)
    p.write_bytes(v if isinstance(v,bytes) else v.encode())
def save(p,obj):put(p,json.dumps(obj,ensure_ascii=False,indent=2)+'\n')
def raw(root):
    return {p.relative_to(root).as_posix():p.read_bytes() for p in sorted(root.rglob('*')) if p.is_file() and not p.name.startswith('.') and '__pycache__' not in p.parts}
def zipit(path,entries):
    path.parent.mkdir(exist_ok=True,parents=True)
    with zipfile.ZipFile(path,'w') as z:
        for n,v in sorted(entries.items()):
            x=zipfile.ZipInfo(n,(2026,1,1,0,0,0));x.external_attr=0o644<<16
            z.writestr(x,v,compress_type=zipfile.ZIP_DEFLATED)
def env():
    return {**os.environ,'GOCACHE':str(LAB/'cache'),'GOWORK':'off','GOPROXY':'off','GOTOOLCHAIN':'local','GOENV':'off','GOSUMDB':'off','GOMAXPROCS':'4','CGO_ENABLED':'1','GOFLAGS':'-mod=vendor -p=3'}
def run(path,*cmd,inp=None,required=True):
    p=subprocess.run(list(cmd),cwd=path,env=env(),capture_output=True,text=True,input=inp,timeout=170)
    if required and p.returncode:raise ValueError((cmd,p.stderr[:950],p.stdout[-800:]))
    return p
def broken(d,mask):
    for i,(f,old,new) in enumerate(faults):
        p=d/f
        v=(SRC/f).read_text()
        assert v.count(old)==1
        put(p,v.replace(old,new) if mask[i]=='1' else v)
def make_counter():
    put(LAB/'count.go',(HERE/'size.go.txt').read_bytes())
    run(LAB,'go','build','-trimpath','-o',LAB/'count',LAB/'count.go')
def measure(d):
    records=json.loads(run(d,LAB/'count',str(d)).stdout)
    seen=set();unique=0
    for item in records.values():
        if item['hash'] not in seen:unique+=item['code']
        seen.add(item['hash'])
    return dict(files=len(records),packages=len({Path(k).parent for k in records}),physical=sum(v['lines'] for v in records.values()),code=sum(v['code'] for v in records.values()),distinct=unique,records=records)
def build_tier(t):
    d=LAB/'scale'/t;d.mkdir(exist_ok=True,parents=True)
    put(d/'LICENSE',(SRC/'LICENSE').read_bytes())
    for f in ['TASK.md','README.md','tickets.json']:put(d/f,(HERE/f).read_bytes())
    put(d/'cmd/statement/main.go',(HERE/'runner.go.txt').read_bytes())
    put(d/'cmd/statement/main_test.go',(HERE/'smoke.go.txt').read_bytes())
    run(d,'gofmt','-w','cmd/statement/main.go','cmd/statement/main_test.go')
    modules={}
    for k,pkgs in tiers.items():
        for pkg in pkgs:
            assert (SRC/'internal'/pkg).is_dir()
            for f in sorted((SRC/'internal'/pkg).iterdir()):
                if not f.name.endswith('_test.go') and (f.suffix=='.go' or f.name=='tznames.txt'):
                    put(d/f.relative_to(SRC),f.read_bytes())
        if k==t:break
    if t!='S':modules['gopkg.in/yaml.v3']=('v3.0.1','third')
    if t=='L':modules['github.com/gorilla/websocket']=('v1.4.2','im')
    go='module '+MOD+'\n\ngo 1.24.0\n'
    manifest=''
    for name,(v,dep) in sorted(modules.items()):
        go+='\nrequire '+name+' '+v+'\n'
        manifest+='# '+name+' '+v+'\n## explicit'+('; go 1.12' if dep=='im' else '')+'\n'+name+'\n'
        for k,b in raw(ROOT/'.local/real19/deps'/dep/'vendor'/name).items():put(d/'vendor'/name/k,b)
    if manifest:put(d/'vendor/modules.txt',manifest)
    put(d/'go.mod',go)
    broken(d,'111')
    return d
def initial():
    make_counter()
    for t in tiers:
        d=build_tier(t)
        m=measure(d);save(OUT/(t+'-inventory.json'),m)
        print(t,{k:v for k,v in m.items() if k!='records'},flush=True)
        b=run(d,'go','build','-trimpath','./...',required=False)
        print(t,b.returncode,b.stderr[:700],flush=True)
        if t=='S':print(run(d,'go','run','-trimpath','./cmd/statement',inp=(HERE/'tickets.json').read_text()).stdout,flush=True)
if __name__=='__main__' and 'build' in sys.argv:initial()

ROOTS={'TestFractions':'时间边界','TestContinuation':'跨页范围','TestPartnerFailure':'拒绝结果'}
def tests(d,cover=False):
    flags=['go','test','-trimpath','-count=1','-json','./internal/replaycheck']
    output=d.parent/(d.name+'.cover')
    if cover:flags+=['-coverpkg=./internal/...','-coverprofile='+str(output)]
    p=run(d,*flags,required=False)
    results={}
    for line in p.stdout.splitlines():
        if not line.startswith('{'):continue
        e=json.loads(line)
        if e.get('Test') and e.get('Action') in ['pass','fail']:results[e['Test']]=e['Action']
    if set(results)!=set(ROOTS)|{'TestLegacy'}:raise RuntimeError((d,p.stderr[:600],p.stdout[-950:]))
    r={'checks':results}
    if cover:
        paths=set()
        for l in output.read_text().splitlines()[1:]:
            f=l.split(':')[0].removeprefix(MOD+'/')
            if l.split()[-1]!='0':paths.add(f)
        r['covered']=sorted(paths)
    return r
def replay(d):
    testcmd=d.parent/('batch-'+d.name)
    run(d,'go','build','-trimpath','-o',testcmd,'./cmd/statement')
    return [json.loads(l) for l in run(d,testcmd,inp=(d/'tickets.json').read_text()).stdout.splitlines()]
def verify(t):
    d=build_tier(t)
    baseline=raw(d)
    zipit(OUT/'starters'/(t+'.zip'),baseline)
    report=measure(d)
    save(OUT/(t+'-inventory.json'),report)
    assert (d/'TASK.md').read_bytes()==(HERE/'TASK.md').read_bytes()
    run(d,'go','build','-trimpath','./...')
    run(d,'go','test','-trimpath','-count=1','./...')
    # Measure exactly what the public replay executes. Count all executable source files in the workspace separately.
    w=LAB/'control'/t;shutil.copytree(d,w)
    first=replay(w)
    put(w/'internal/replaycheck/probe_test.go',(HERE/'probe.go.txt').read_bytes())
    matrix={}
    for mask in ('111','000','100','010','001','110','101','011'):
        broken(w,mask)
        x=tests(w,mask=='111')
        expected={k:('fail' if mask[i]=='1' else 'pass') for i,k in enumerate(ROOTS)}
        expected['TestLegacy']='pass'
        assert x['checks']==expected,(mask,x,expected)
        matrix[mask]=x
    broken(w,'000')
    last=replay(w)
    assert first!=last
    for name,r in [('original',last),('defective',first)]:
        assert r[0]['success'] and r[0]['ids']==['K21']
    assert last[1]['ids']==['A18'] and first[1]['ids']==['A17']
    assert first[2]['ids']==['G19','S20','M44','E11'] and last[2]['ids']==['G19','S20','M44']
    assert first[3]['success'] and not last[3]['success']
    # Extract the same two steps from an end-to-end run, with no hidden test calls.
    run(w,'go','test','-trimpath','-count=1','./cmd/statement')
    coverdir=LAB/'cover'/t;coverdir.mkdir(exist_ok=True,parents=True)
    binfile=LAB/'cover'/('tool-'+t)
    run(d,'go','build','-trimpath','-cover','-o',binfile,'./cmd/statement')
    proc=subprocess.run([binfile],input=(d/'tickets.json').read_text(),cwd=d,env={**env(),'GOCOVERDIR':str(coverdir)},capture_output=True,text=True,check=True)
    assert [json.loads(l) for l in proc.stdout.splitlines()]==first
    cv=LAB/'cover'/(t+'.out')
    run(d,'go','tool','covdata','textfmt','-i='+str(coverdir),'-o='+str(cv))
    executed=sorted({l.split(':')[0].removeprefix(MOD+'/') for l in cv.read_text().splitlines()[1:] if l.split()[-1]!='0' and l.startswith(MOD+'/')})
    assert set(executed)<=set(report['records'])
    result=dict(matrix=matrix,before=first,after=last,replayFiles=executed,archive=sha((OUT/'starters'/(t+'.zip')).read_bytes()),files={n:sha(b) for n,b in baseline.items()})
    save(OUT/(t+'-evidence.json'),result)
    print(t,report['code'],len(executed),'build, replay, 8 controls OK',flush=True)
    return result
def validate():
    make_counter()
    # Same authored changes, replay inputs, and oracle in all tiers.
    with ThreadPoolExecutor(max_workers=3) as pool:
        tested=list(pool.map(verify,tiers))
    for i in (0,1):
        a,b=tested[i],tested[i+1]
        assert all(b['files'][n]==h for n,h in a['files'].items() if not n.startswith('vendor/') and n not in ('go.mod',))
        assert a['before']==b['before'] and a['after']==b['after'] and a['matrix']==b['matrix']
    d=LAB/'scale/S'
    patch=''.join(''.join(difflib.unified_diff((d/k).read_text().splitlines(True),(SRC/k).read_text().splitlines(True),'a/'+k,'b/'+k)) for k,_,_ in faults)
    put(OUT/'repair.diff',patch)
    put(OUT/'probe.go.txt',(HERE/'probe.go.txt').read_bytes())
    for k in tiers:run(LAB/'scale'/k,'git','apply','--check',OUT/'repair.diff')
    save(OUT/'provenance.json',dict(pr=json.loads((SRC.parent/'pin.json').read_text()),changes='synthetic faults in original revision, custom replay command',oracle=sha((HERE/'probe.go.txt').read_bytes()),go=run(ROOT,'go','version').stdout.strip()))
if __name__=='__main__' and 'verify' in sys.argv:validate()

