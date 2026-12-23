"""Build isolated Go binaries from the frozen starter. No model or registry calls."""
from run import here,work,images,trial
from pathlib import Path
import sys,tarfile,subprocess,tempfile,io,zipfile,os,hashlib,json,shutil
starter=here/'starter.zip'
def _gofmt(raw):
 return subprocess.run([shutil.which('gofmt') or 'gofmt'],input=raw,capture_output=True,check=True).stdout
def prepare():
 src=work/'src'
 entries={}
 for p in [here/x for x in ['TASK.md','PRD.md','BOUNDS.md']]+[src/'go.mod',src/'go.sum']+list((src/'vendor').rglob('*')):
  if not p.is_file():continue
  n=p.name if p.parent==here else p.relative_to(src).as_posix()
  raw=p.read_bytes()
  if n.startswith('vendor/') and n.endswith('.go'):raw=_gofmt(raw)
  entries[n]=raw
 with zipfile.ZipFile(starter,'w',compression=zipfile.ZIP_DEFLATED) as z:
  for n,raw in sorted(entries.items()):
   zi=zipfile.ZipInfo(n,(2026,1,1,0,0,0))
   zi.external_attr=0o644<<16
   z.writestr(zi,raw,compress_type=zipfile.ZIP_DEFLATED)
 print(len(entries),hashlib.sha256(starter.read_bytes()).hexdigest())
def build(candidate=None):
 with zipfile.ZipFile(starter) as z:files={n:z.read(n) for n in z.namelist()}
 out=work
 if candidate is None:files['cmd/server/main.go']=(here/'reference.go.txt').read_bytes()
 else:
  candidate=Path(candidate).resolve()
  for n,b in files.items():
   if (candidate/n).read_bytes()!=b:raise ValueError('protected file changed: '+n)
  for p in candidate.rglob('*'):
   if p.is_symlink():raise ValueError('symlink')
   if not p.is_file():continue
   n=str(p.relative_to(candidate))
   if n in files or '.git' in p.parts:continue
   if n.startswith('vendor/') or p.name in ('go.mod','go.work','go.sum'):raise ValueError(n)
   if p.suffix in ('.go','.json','.sql','.txt','.md','.yaml','.html') or 'testdata' in p.parts:files[n]=p.read_bytes()
  out=Path(tempfile.mkdtemp(prefix='takeout-answers-',dir=work))
 data=io.BytesIO()
 with tarfile.open(fileobj=data,mode='w') as archive:
  for n,b in files.items():
   if n.startswith('/') or '..' in Path(n).parts:raise ValueError(n)
   f=tarfile.TarInfo(n);f.size=len(b)
   archive.addfile(f,io.BytesIO(b))
 r=subprocess.run(['docker','run','--rm','--pull=never','-i','--network','none','--user','65532','--cap-drop','ALL','--security-opt','no-new-privileges','--read-only','--cpus','3','--memory','1500m','--pids-limit','150','--tmpfs','/tmp:rw,exec,nosuid,size=1000m,mode=1777','-e','HOME=/tmp','-e','GOCACHE=/tmp/cache','-e','GOPROXY=off','-e','CGO_ENABLED=0','-e','GOTOOLCHAIN=local','-e','GOMAXPROCS=3',images['go'],'sh','-ec','cd /tmp; mkdir build; cd build; tar xf -; go build -buildvcs=false -mod=vendor -trimpath ./... && go build -buildvcs=false -mod=vendor -trimpath -o /tmp/server ./cmd/server; cat /tmp/server'],input=data.getvalue(),stdout=subprocess.PIPE,check=True,timeout=300)
 if not r.stdout.startswith(b'\x7fELF'):raise ValueError('missing binary')
 binary=out/'server';binary.write_bytes(r.stdout)
 print('built',binary,hashlib.sha256(r.stdout).hexdigest(),flush=True)
 return binary
if __name__=='__main__':
 work.mkdir(parents=True,exist_ok=True)
 if sys.argv[1:]==['prepare']:prepare()
 elif sys.argv[1:]==['reference']:build()
 elif len(sys.argv)==3 and sys.argv[1]=='grade':
  binary=build(sys.argv[2]);passed=True
  for phase in ('basic','late','takeover','performance'):
   result=trial('candidate',phase,binary)
   passed &= all(result['checks'].values())
  if not passed:raise SystemExit(1)
 else:raise SystemExit('prepare | reference | grade CANDIDATE')
