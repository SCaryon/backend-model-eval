"""Local checks of the sealed examples only. No model client or submitted code."""
from pathlib import Path
import zipfile,json,os,tempfile,hashlib,subprocess,sys,shutil,concurrent.futures
ROOT=Path(__file__).resolve().parent
REPORT=ROOT/'output/仓库定位排查'
load=lambda p:json.loads(p.read_text())
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def check_zip(z,d):
    with zipfile.ZipFile(z) as f:
        assert not f.testzip()
        assert all(not Path(k).is_absolute() and '..' not in Path(k).parts for k in f.namelist())
        f.extractall(d)
def work(tmp,k):
    d=tmp/k
    check_zip(REPORT/'starters'/(k+'.zip'),d)
    env={**os.environ,'GOTOOLCHAIN':'local','GOENV':'off','GOCACHE':str(tmp/'cache'),'GOWORK':'off','GOMAXPROCS':'3','CGO_ENABLED':'1','GOSUMDB':'off','GOPROXY':'off','GOFLAGS':'-mod=vendor -p=3'}
    def run(*cmd,inp=None,required=True):
        r=subprocess.run(cmd,cwd=d,env=env,capture_output=True,text=True,input=inp,timeout=240)
        if required and r.returncode:raise RuntimeError((k,r.stderr[-650:],r.stdout[-510:]))
        return r.stdout
    evidence=load(REPORT/(k+'-evidence.json'))
    assert sha(REPORT/'starters'/(k+'.zip'))==evidence['archive']
    inventory=json.loads(run(tmp/'count',d))
    assert inventory==load(REPORT/(k+'-inventory.json'))['records']
    run('go','build','-trimpath','./...')
    if k.startswith('IM'):
        f=d/'internal/conversation_msg/diagnostic_test.go'
        shutil.copyfile(REPORT/'im-check.go.txt',f)
        for mode in ['old','fixed']:
            if mode=='fixed':run('git','apply',REPORT/('im-'+k[-1]+'.diff'))
            lines=run('go','test','-json','-trimpath','-count=1','-run','^TestOffline$','./internal/conversation_msg',required=False)
            scores={e['Test'].split('/',1)[1]:e['Action'] for s in lines.splitlines() if s.startswith('{') and (e:=json.loads(s)).get('Test','').startswith('TestOffline/') and e['Action'] in ('pass','fail')}
            assert scores==evidence[mode],(k,mode,scores)
    else:
        run('go','test','-trimpath','./...')
        def replay(key):
            lines=run('go','run','-trimpath','./cmd/statement',inp=(d/'tickets.json').read_text())
            assert [json.loads(s) for s in lines.splitlines()]==evidence[key]
        replay('before')
        run('git','apply',REPORT/'repair.diff')
        replay('after')
        checks=d/'internal/replaycheck';checks.mkdir()
        shutil.copyfile(REPORT/'probe.go.txt',checks/'probe_test.go')
        shutil.copyfile(REPORT/'witness.go.txt',d/'cmd/statement/incident_test.go')
        fault=['internal/ocpi/envelope.go','internal/ocpi/paging.go','internal/ocpi/client/client.go']
        normal={n:(d/n).read_bytes() for n in fault}
        expected=load(REPORT/'diagnosis-controls.json')[k]
        with zipfile.ZipFile(REPORT/'starters'/(k+'.zip')) as z:
            for mask in expected:
                for n,b in zip(fault,mask):(d/n).write_bytes(z.read(n) if b=='1' else normal[n])
                lines=run('go','test','-json','-trimpath','-count=1','./internal/replaycheck','./cmd/statement',required=False)
                tests={e['Test']:e['Action'] for s in lines.splitlines() if s.startswith('{') and (e:=json.loads(s)).get('Test') and e['Action'] in ('pass','fail','skip')}
                assert tests==dict(expected[mask],**evidence['matrix'][mask]['checks']),(k,mask,tests)
    print(k,'verified',flush=True)
def main():
    for s in (ROOT/'manifest.sha256').read_text().splitlines():
        h,n=s.split('  ',1)
        assert sha(ROOT/n)==h,n
    print('Manifest OK',flush=True)
    if '--hash-only' in sys.argv:return
    with tempfile.TemporaryDirectory() as tmp:
        t=Path(tmp)
        if '--migration' in sys.argv:
            env={**os.environ,'LAB':str(t)}
            d=t/'output/聊天记录在线迁移'
            pkg=t/'experiments/im-live'
            shutil.copytree(ROOT/'experiments/im-live',pkg)
            check_zip(ROOT/'output/聊天记录在线迁移/starter.zip',t/'starter')
            shutil.copytree(t/'starter/third_party',t/'third_party')
            for a in [['assemble.py'],['accept.py','all']]:
                subprocess.run([sys.executable,'-B',pkg/a[0],*a[1:]],env=env,cwd=t,check=True)
            for f in ['ref.diff','snapshot.diff']:assert sha(d/f)==sha(ROOT/'output/聊天记录在线迁移'/f)
            print('Migration checks matched.')
            return
        shutil.copyfile(REPORT/'size.go.txt',t/'count.go')
        subprocess.run(['go','build','-trimpath','-o',t/'count',t/'count.go'],cwd=t,env={**os.environ,'GOTOOLCHAIN':'local','GOCACHE':str(t/'cache'),'GOPROXY':'off','GOWORK':'off','GOSUMDB':'off'},check=True)
        with concurrent.futures.ThreadPoolExecutor(max_workers=3) as ex:
            list(ex.map(lambda k:work(t,k),['S','IM-B','M','L','IM-D']))
if __name__=='__main__':main()
