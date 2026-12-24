"""Offline acceptance. Never execute submitted programs on the host."""
from pack import *
import shlex
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"bench"))
import go_checks as go
import diagnose,uuid,unicodedata,time,datetime
from concurrent.futures import ThreadPoolExecutor
def tree(d):
    return {unicodedata.normalize('NFC',f.relative_to(d).as_posix()):f.read_bytes() for f in d.rglob('*') if f.is_file() and not f.is_symlink() and '.git' not in f.relative_to(d).parts}
def container(d,script,stdin='',*,wall=360):
    label='field-'+uuid.uuid4().hex[:16]
    d.chmod(0o755)
    for p in d.rglob('*'):
        assert not p.is_symlink()
        p.chmod(0o755 if p.is_dir() else 0o644)
    args=['docker','run','-i','--rm','--name',label,
          *go.sandbox(memory=1480,tmp=1080,pids=190,cgo=True,env={"LAB":"/tmp/lab","SCHEMA_DIR":"/project"}),
          '--mount',f'type=bind,src={d},dst=/project,readonly','-w','/project']
    try:
        r=subprocess.run([*args,diagnose.IMAGE,'sh','-ec',script],input=stdin,capture_output=True,text=True,timeout=wall)
    except subprocess.TimeoutExpired:
        subprocess.run(['docker','rm','-f',label],capture_output=True,timeout=20)
        raise RuntimeError('container wall time, inspect')
    if r.returncode in (125,126,127,137):raise RuntimeError('container failed '+r.stderr[-520:])
    return r
def migration(d,own):
    if own:
        # sh -e must not hide later package test results or build failures.
        r=container(d,f"""rc=0
for app in chat ops relay views; do
    (cd "$app" && {shlex.join(go.test_command(seconds=60))}) || rc=1
done
exit "$rc"
""")
        combined=r.stdout+'\n'+r.stderr
        out={'passed':r.returncode==0,'log':combined[-1500:],'cases':{}}
        evidence=go.parse_self_test_log(r.stdout)
        out["cases"]=evidence["cases"]
        if evidence["buildFailed"] or (r.returncode and not evidence["sawJson"]):
            out["failure"]="compile"
        return out
    build='''mkdir -p /tmp/lab/bin
for app in chat ops relay views;do
  ( cd "$app" && __BUILD__ )
done
python3 -B -I -'''
    build=build.replace("__BUILD__",go.build_script(output="/tmp/lab/bin/worker")+
                        ' && mv /tmp/lab/bin/worker "/tmp/lab/bin/$app"')
    verifier=(HERE.parent/'bench/wire.py').read_text()+'\n'+(HERE/'accept.py').read_text().split("if __name__==")[0]+'''
legacy=False
with tempfile.TemporaryDirectory(dir=LAB) as tmp:
    d=Path(tmp)/'data'
    dev.boot(d,['acme'])
    previous=dev.ROOT
    try:
        dev.ROOT=LAB
        dev.legacy(d)
        legacy=True
    except (RuntimeError,ValueError,subprocess.CalledProcessError) as e: print('legacy error',str(e)[:320])
    finally:dev.ROOT=previous
profiles=[]
for n,rooms in [(517,7),(2049,13),(8193,23)]:
    profiles.append(exercise(dict.fromkeys(ROLES,''),n,rooms,True,True))
print(json.dumps(dict(legacy=legacy,profiles=profiles,continuity=continuity()),ensure_ascii=False))
'''
    r=container(d,build,verifier)
    if r.returncode:
        if 'Traceback' in r.stderr:raise RuntimeError(r.stderr[-650:])
        return {'passed':False,'failure':'compile','log':r.stderr[-1500:],'profiles':[]}
    a=json.loads(r.stdout.splitlines()[-1])
    a['passed']=(a['legacy'] and len(a['profiles'])==3 and all(x['pass'] for x in a['profiles'])
                 and all(a['continuity'][k]['pass'] for k in ('tenant','busy','restart')))
    a['log']=r.stdout[:r.stdout.rfind('\n',0,-1)][-450:]
    return a
def verify(key,path):
    src=SRC/(key+'.zip')
    assert sha(src.read_bytes())==next(x['sha'] for x in load(OUT/'catalog.json')['profiles'] if x['key']==key)
    old=readzip(src)
    data=tree(path)
    delta=[n for n in sorted(old.keys()|data.keys()) if old.get(n)!=data.get(n)]
    tests=[n for n in delta if n.endswith('_test.go') and n not in old]
    result=dict(task=key,files=delta,tests=tests,diagnosisFile=bool(data.get('DIAGNOSIS.md',b'').strip()))
    if key in ('S','M','L'):
        result.update(diagnose.trial(key,path))
    else:
        protected=[n for n in delta if n.startswith(('vendor/','third_party/','schema/')) or n.endswith(('go.mod','go.sum')) or n in old and (not n.endswith('.go') or n.endswith('_test.go'))]
        if protected:raise ValueError('protected inputs changed '+str(protected[:10]))
        new=dict(data)
        clean={n:v for n,v in new.items() if n not in tests}
        move=key=='move'
        if not move:
            reserved='internal/conversation_msg/r2_offline_test.go'
            assert reserved not in new
            clean[reserved]=(OUT/'im-check.go.txt').read_bytes()
        with tempfile.TemporaryDirectory(prefix='r2-grade-') as base:
            def run(own):
                d=Path(base)/('own' if own else 'blackbox')
                unpack(new if own else clean,d)
                return migration(d,own) if move else diagnose.test(d)
            with ThreadPoolExecutor(max_workers=2) as pool:
                hidden,own=pool.map(run,[False,True])
        if not move:
            result['cases']={n.split('/TestOffline/')[1]:v for n,v in hidden['cases'].items() if '/TestOffline/' in n}
            expected=load(OUT/'controls'/(key+'.json'))['good']
            if not tests and own['failure']=='empty':own['passed']=True
            result['repair']=hidden['passed'] and result['cases']==expected
        else:result['repair']=hidden['passed']
        result.update(regression=own['passed'],checks={'repair':hidden,'submitted':own})
    result['accepted']=bool(result['repair'] and result['regression'])
    return result
def calibrate(key):
    with tempfile.TemporaryDirectory(prefix='r2-positive-') as tmp:
        d=Path(tmp);unpack(readzip(SRC/(key+'.zip')),d)
        patch=MV/'ref.diff' if key=='move' else OUT/(key+'.diff')
        subprocess.run(['git','apply',patch],cwd=d,check=True)
        a=verify(key,d)
        save(OUT/'controls'/('docker-'+key+'.json'),a)
        print(key,a['accepted'],a.get('cases'),[x.get('failure','ok') for x in a['checks']['repair'].get('profiles',[])],flush=True)
        if not a['accepted']:print(str(a['checks'])[-700:],flush=True)
        assert a['accepted']
if __name__=='__main__' and sys.argv[1]=='controls':
    with ThreadPoolExecutor(max_workers=2) as pool:list(pool.map(calibrate,sys.argv[2:]))
