"""Rebuild the six candidates without changing the frozen initial review."""
from pathlib import Path
import zipfile,os,sys,json,hashlib,subprocess,shutil,tempfile,threading,io
HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
LAB=Path(os.environ.get('TRIAL',tempfile.gettempdir()))
OUT=ROOT/'output/新题修订与试跑'
V1=ROOT/'output/仓库定位排查'
MV=ROOT/'output/聊天记录在线迁移'
SRC=OUT/'starters'
B=ROOT/'.local/field-r2'
KEYS=['S','M','L','IM-B','IM-D','move']
def sha(b):return hashlib.sha256(b).hexdigest()
def load(p):return json.loads(p.read_text())
def put(p,b):
    p.parent.mkdir(exist_ok=True,parents=True)
    p.write_bytes(b.encode() if isinstance(b,str) else b)
def save(p,data):put(p,json.dumps(data,ensure_ascii=False,indent=2)+'\n')
def readzip(p):
    with zipfile.ZipFile(p) as z:
        assert all(not n.startswith('/') and '..' not in Path(n).parts for n in z.namelist())
        return {n:z.read(n) for n in z.namelist() if not n.endswith('/')}
def zipit(path,items):
    path.parent.mkdir(exist_ok=True,parents=True)
    with zipfile.ZipFile(path,'w') as z:
        for n,b in sorted(items.items()):
            info=zipfile.ZipInfo(n,(2026,1,1,0,0,0));info.external_attr=0o644<<16
            z.writestr(info,b,compress_type=zipfile.ZIP_DEFLATED)
def go(s):
    return subprocess.run(['gofmt'],input=s.encode() if isinstance(s,str) else s,stdout=subprocess.PIPE,check=True).stdout
def env():
    return {**os.environ,'GOENV':'off','GOPROXY':'off','GOWORK':'off','GOTOOLCHAIN':'local','GOSUMDB':'off','CGO_ENABLED':'1','GOCACHE':str(Path(os.environ['IM_OLD'])/'cache'),'GOMAXPROCS':'3','PYTHONDONTWRITEBYTECODE':'1'}
def unpack(items,d):
    for n,b in items.items():put(d/n,b)
def base(k):
    if k=='move':p,check=MV/'starter.zip',load(MV/'inputs.json')['starter']
    else:p,check=V1/'starters'/(k+'.zip'),load(V1/(k+'-evidence.json'))['archive']
    assert sha(p.read_bytes())==check
    return readzip(p)
def pack(k,v):
    p=SRC/(k+'.zip')
    assert v['TASK.md']==base(k)['TASK.md']
    zipit(p,v)
    return dict(key=k,starter='starters/'+p.name,sha=sha(p.read_bytes()),prompt=v['TASK.md'].decode().strip())
def manifest():
    rows=[]
    for k in KEYS:
        p=SRC/(k+'.zip')
        data=readzip(p)
        assert data['TASK.md']==base(k)['TASK.md']
        rows.append(dict(key=k,starter='starters/'+p.name,sha=sha(p.read_bytes()),prompt=data['TASK.md'].decode().strip()))
    save(OUT/'catalog.json',dict(release='r2',profiles=rows))
if __name__=='__main__':manifest()
