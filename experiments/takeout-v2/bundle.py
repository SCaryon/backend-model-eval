"""Create the offline calibration archive, excluding credentials and model traces."""
import hashlib,json,zipfile,sys,subprocess,tempfile,shutil
from pathlib import Path
from verify import verify
from run import images
here=Path(__file__).resolve().parent
def digest(b):return hashlib.sha256(b).hexdigest()
def make():
 verify()
 data={p.relative_to(here).as_posix():p.read_bytes() for p in here.rglob('*') if p.is_file() and not p.is_symlink() and not any(n.startswith('.') or n=='__pycache__' for n in p.relative_to(here).parts)}
 for n,b in data.items():
  if not n.endswith('.zip'):
   assert str(Path.home()).encode() not in b,n
 metadata=dict(scope='takeout-v2 offline calibration',images=images,files={n:digest(b) for n,b in sorted(data.items())})
 data['manifest.json']=(json.dumps(metadata,ensure_ascii=False,indent=2)+'\n').encode()
 dest=here.parents[1]/'output/外卖交易与履约-v2-校准包.zip'
 dest.parent.mkdir(exist_ok=True)
 with zipfile.ZipFile(dest,'w') as z:
  z.write(here.parent/'frozen-launchers.zip','experiments/frozen-launchers.zip')
  for n,b in sorted(data.items()):
   z.writestr(zipfile.ZipInfo('experiments/takeout-v2/'+n,(2026,1,1,0,0,0)),b,compress_type=zipfile.ZIP_DEFLATED)
 with tempfile.TemporaryDirectory() as tmp,zipfile.ZipFile(dest) as z:
  assert not z.testzip()
  z.extractall(tmp);d=Path(tmp)/'experiments/takeout-v2'
  assert all(digest((d/k).read_bytes())==v for k,v in metadata['files'].items())
  subprocess.run([sys.executable,'-B','verify.py'],cwd=d,check=True)
 print(dest.name,len(data),dest.stat().st_size,digest(dest.read_bytes()))
if __name__=='__main__':make()
