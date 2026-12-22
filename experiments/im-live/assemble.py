"""Build local candidate worktrees. The starter archive has no oracle, answers or previous submissions."""
import os, shutil,hashlib,json,tempfile,subprocess,zipfile,sys,difflib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1];OUT=ROOT/'output/聊天记录在线迁移'
OUT.mkdir(parents=True,exist_ok=True)
LAB=Path(os.environ['LAB'])
WORK=LAB/'trees'
ROLES=['chat','relay','views','ops']
BASE='go-sqlite3'
DRIVER=ROOT/'.local/real19/deps/im/vendor/github.com/mattn'/BASE
def put(p,v):
    p.parent.mkdir(exist_ok=True,parents=True)
    p.write_bytes(v if isinstance(v,bytes) else v.encode())
def save(p,v):put(p,json.dumps(v,indent=2,ensure_ascii=False)+'\n')
def text(name):return (HERE/'templates'/name).read_text()
def sub(s,old,new):
    assert s.count(old)==1,old
    return s.replace(old,new)
def zipfiles(p,entries):
    with zipfile.ZipFile(p,'w',compression=zipfile.ZIP_DEFLATED) as z:
        for k,v in sorted(entries.items()):
            meta=zipfile.ZipInfo(k,(2026,1,1,0,0,0));meta.external_attr=0o644<<16
            z.writestr(meta,v,compress_type=zipfile.ZIP_DEFLATED)
def files(d):return {p.relative_to(d).as_posix():p.read_bytes() for p in sorted(d.rglob('*')) if p.is_file() and not any(k in p.parts for k in ('__pycache__','.DS_Store'))}
def sha(b):return hashlib.sha256(b).hexdigest()
def hashes(d):return {n:sha(v) for n,v in files(d).items()}
def driver():
    dest=WORK/'third_party'/BASE
    if not (dest/'go.mod').exists():
        if DRIVER.is_dir():
            for f in DRIVER.iterdir():
                if f.is_file():put(dest/f.name,f.read_bytes())
            put(dest/'go.mod',(ROOT/'.local/real19/mod/github.com/mattn/go-sqlite3@v1.14.22/go.mod').read_bytes())
        else:shutil.copytree(ROOT/'third_party'/BASE,dest)
    return dest
def materialize(name):
    d=WORK/name
    live=name!='old'
    shutil.copytree(HERE/'public',d,ignore=shutil.ignore_patterns('__pycache__','.DS_Store'))
    for f in sorted(d.rglob('*.go.txt')):f.rename(f.with_suffix(''))
    (d/'third_party').mkdir()
    (d/'third_party'/BASE).symlink_to(driver(),target_is_directory=True)
    for role in ROLES:
        m=d/role
        put(m/'go.mod',f'module office.test/{role}\n\ngo 1.24.0\n\nrequire github.com/mattn/go-sqlite3 v1.14.22\n\nreplace github.com/mattn/go-sqlite3 => ../third_party/go-sqlite3\n')
        def generate(path,s):put(m/'internal'/path,s.replace('office.test/APP/',f'office.test/{role}/'))
        generate('cli/cli.go',text('cli.go.txt'))
        if role!='ops':generate('route/route.go',text('online.go.txt' if live else 'local.go.txt'))
        pairs={'chat':['append','recall'],'relay':['append'],'views':['page','digest'],'ops':[]}[role]
        for base in pairs:
            body=text(base+'.go.txt')
            dest=body.splitlines()[0].split()[1]+'/'+base+'.go'
            generate(dest,sub(body,'// WEST',text('west_'+base+'.txt') if live else ''))
        if role=='ops':
            generate('admin/commands.go',sub(text('admin.go.txt'),'// EXTEND','case "move":e=schedule(tx,dir,q,zone)\ncase "tick":e=advance(tx,dir,q,zone)' if live else ''))
            if live:
                generate('admin/job.go',sub(text('job.go.txt'),'// SNAPSHOT',text('snapshot.txt') if name=='snapshot' else ''))
                generate('conversion/convert.go',text('convert.go.txt'))
    cmd=['gofmt','-w']+[str(f) for r in ROLES for f in sorted((d/r).rglob('*.go'))]
    subprocess.run(cmd,check=True)
    return d
def env():
    return {**os.environ,'GOENV':'off','CGO_ENABLED':'1','GOPROXY':'off','GOSUMDB':'off','GOTOOLCHAIN':'local','GOWORK':'off','GOCACHE':str(LAB/'cache'),'GOMAXPROCS':'4'}
def build(name,role):
    dest=LAB/'bin'/name/role
    dest.parent.mkdir(parents=True,exist_ok=True)
    subprocess.run(['go','build','-trimpath','-o',dest,'.'],cwd=WORK/name/role,env=env(),check=True,timeout=150)
def prepare():
    driver()
    trees={n:materialize(n) for n in ('old','ref','snapshot')}
    starter=files(trees['old'])
    for k,v in files(driver()).items():starter['third_party/'+BASE+'/'+k]=v
    zipfiles(OUT/'starter.zip',starter)
    old=files(trees['old'])
    rec={}
    for name,d in trees.items():
        data=files(d)
        changed=[k for k in sorted(set(old)|set(data)) if old.get(k)!=data.get(k)]
        rec[name]=dict(files={k:sha(v) for k,v in data.items()},changed=changed)
        if changed:
            patch=''.join(''.join(difflib.unified_diff(old.get(k,b'').decode().splitlines(True),data[k].decode().splitlines(True),'a/'+k if k in old else '/dev/null','b/'+k)) for k in changed)
            put(OUT/(name+'.diff'),patch)
    save(OUT/'inputs.json',dict(versions=rec,driver=hashes(driver()),starter=sha((OUT/'starter.zip').read_bytes()),go=subprocess.check_output(['go','version'],env=env(),text=True).strip()))
    print('Starter',len(starter),'entries',len(rec['ref']['changed']),'changed',flush=True)
    build('old','chat')
    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(lambda a:build(*a),[(n,r) for n in trees for r in ROLES if (n,r)!=('old','chat')]))
    print('All commands built.',flush=True)
if __name__=='__main__':prepare()
