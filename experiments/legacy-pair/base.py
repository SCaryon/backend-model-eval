from pathlib import Path
import os,json,sys,hashlib,shutil,subprocess,tempfile,zipfile,datetime
from concurrent.futures import ThreadPoolExecutor,as_completed
HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
R2=ROOT/'output/新题修订与试跑'
OUT=ROOT/'output/对账遗留代码对照'
WORK=ROOT/'.local/legacy-pair'
LAB=Path(os.environ.get('LAB',tempfile.gettempdir()))
C=OUT/'controls'
CHECK=OUT/'checks'
KEYS=('A','B')
FAMILIES=('neon','helium','carbon','hydrogen')
FILES=['internal/ocpi/envelope.go','internal/ocpi/paging.go','internal/ocpi/client/client.go']
CORE=['TestFractions','TestContinuation','TestPartnerFailure','TestLegacy','TestDeskStatement']
SIDES=['Test'+route+area for route in ['Register','Rebuild'] for area in ['Clock','Reader','Queue']]
ALL=CORE+SIDES+['TestMixedShifts']
def now():return datetime.datetime.now(datetime.timezone.utc).isoformat()
def sha(v):return hashlib.sha256(v).hexdigest()
def put(f,v):
 f.parent.mkdir(exist_ok=True,parents=True)
 f.write_bytes(v.encode() if isinstance(v,str) else v)
def load(f):return json.loads(f.read_text())
def save(f,v):
 t=f.with_suffix(f'.{os.getpid()}.tmp')
 put(t,json.dumps(v,ensure_ascii=False,indent=2)+'\n');t.replace(f)
def tree(d):
 return {p.relative_to(d).as_posix():p.read_bytes() for p in sorted(d.rglob('*')) if p.is_file() and not p.is_symlink() and '.git' not in p.relative_to(d).parts}
def readzip(f):
 with zipfile.ZipFile(f) as z:
  assert all(not Path(n).is_absolute() and '..' not in Path(n).parts for n in z.namelist())
  return {n:z.read(n) for n in z.namelist() if not n.endswith('/')}
def zipit(f,files):
 f.parent.mkdir(exist_ok=True,parents=True)
 with zipfile.ZipFile(f,'w') as z:
  for n,b in sorted(files.items()):
   assert not Path(n).is_absolute() and '..' not in Path(n).parts
   i=zipfile.ZipInfo(n,(2026,1,1,0,0,0));i.external_attr=0o644<<16
   z.writestr(i,b,compress_type=zipfile.ZIP_DEFLATED)
def unpack(a,d):
 for n,v in a.items():
  assert not Path(n).is_absolute() and '..' not in Path(n).parts
  put(d/n,v)
def run(cmd,cwd=None,allow=False,stdin=None,timeout=200):
 env={**os.environ,'GOENV':'off','GOWORK':'off','GOTOOLCHAIN':'local','GOCACHE':str(LAB/'compile'),'GOSUMDB':'off','GOPROXY':'off','GOMAXPROCS':'3','CGO_ENABLED':'1'}
 r=subprocess.run(cmd,cwd=cwd,env=env,input=stdin,capture_output=True,timeout=timeout)
 if r.returncode and not allow:raise ValueError((cmd,r.stderr.decode()[-950:],r.stdout.decode()[-430:]))
 return r
def go(f):return run(['gofmt'],stdin=f.read_text().replace('APP/','github.com/wolffseb/cli-cpms/internal/').encode()).stdout
def starter(k):return OUT/'starters'/(k+'.zip')
def dataset(k):
 f=starter(k)
 assert sha(f.read_bytes())==next(x['sha'] for x in load(OUT/'catalog.json')['profiles'] if x['key']==k)
 return readzip(f)
def probes():
 return {'internal/replaycheck/'+n+'_test.go':(CHECK/(n+'.go.txt')).read_bytes() for n in ('protocol','shift')}|{'cmd/statement/customer_replay_test.go':(CHECK/'desk.go.txt').read_bytes()}
def cases(stdout):
 events=[json.loads(l) for l in stdout.decode().splitlines() if l.startswith('{')]
 return {a['Test']:a['Action'] for a in events if a.get('Test') in ALL and a.get('Action') in ['pass','fail','skip']}
def failed(results):return [n for n in ALL if results.get(n)!='pass']
