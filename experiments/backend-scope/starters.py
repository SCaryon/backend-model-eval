"""Assemble clean review candidates. No model or remote runners are connected."""
from history import fast_charge,build_backup,D,run,OUT,HOME,HERE,put
from make import zipit,files,PROJECTS,env
from pathlib import Path
import json,hashlib,tempfile,subprocess,zipfile,shutil
names=['im','charge','backup','sync','split']
def digest(s):return hashlib.sha256(s).hexdigest()
def docs(area):
    return {'TASK.md':(HERE/area/'TASK.md').read_bytes(),'README.md':(HERE/area/'README.md').read_bytes(),
            'docs/'+('对账.md' if area=='charge' else '对接.md'):(HERE/area/'WIRE.md').read_bytes()}
def stage():
    old=D/'charge'
    fast_charge(old)
    zipit(OUT/'starters/charge.zip',{**files(old),**docs('charge')})
    old=D/'backup'
    build_backup(old,'old')
    entries=files(old)
    del entries['internal/adapter/http/download_test.go']
    zipit(OUT/'starters/backup.zip',{**entries,**docs('backup')})
    with zipfile.ZipFile(HOME/'output/多端未读-2x2/starters/D.zip') as z:
        entries={n:z.read(n) for n in z.namelist() if n not in ['TASK.md','incident.json']}
        entries['docs/业务约定.md']=('### 业务约定'+z.read('TASK.md').decode().split('### 业务约定')[1]).encode()
        entries['TASK.md']=(HERE/'im/TASK.md').read_bytes()
        zipit(OUT/'starters/im.zip',entries)
    report={}
    for n in names:
        zpath=OUT/'starters'/(n+'.zip')
        tmp=D/'unpacked'/n
        with zipfile.ZipFile(zpath) as z:
            assert z.testzip()==None
            paths=z.namelist()
            assert all(not f.startswith('/') and '..' not in Path(f).parts for f in paths)
            assert not any(Path(f).name in ['download_test.go','isolated_test.go','replay_test.go','judge.py','observations.json','incident.json'] or f.endswith('.diff') for f in paths)
            brief=z.read('TASK.md').decode().strip()
            assert brief==(HERE/n/'TASK.md').read_text().strip()
            assert len(brief)<=65 and '\n' not in brief and all(no not in brief for no in ['.go','接口','API','算法','提示','代码','重试','幂等','游标','测试','./','TODO','http'])
            z.extractall(tmp)
        put(OUT/'briefs'/(n+'.md'),brief+'\n')
        checks={}
        if n!='im':
            for role in PROJECTS.get(n,['.']):
                r=subprocess.run(['go','test','-count=1','./...'],env=env(),cwd=tmp/role,text=True,capture_output=True,timeout=150)
                assert r.returncode==0,(n,role,r.stderr[-700:],r.stdout[-900:])
                checks[role]='legacy-build-ok'
            for variant in ['ref','alt']:
                patch=OUT/'patches'/(('download' if n=='backup' else n)+'-'+variant+'.diff')
                subprocess.run(['git','apply','--check',str(patch)],cwd=tmp,check=True,capture_output=True)
        else:
            with zipfile.ZipFile(HOME/'output/多端未读-2x2/starters/D.zip') as z:
                assert all(z.read(k)==(tmp/k).read_bytes() for k in z.namelist() if k not in ('TASK.md','incident.json'))
                checks['.']='same-as-verified-D'
        src=[k for k in paths if k.endswith('.go') and not k.endswith('_test.go') and not 'vendor' in Path(k).parts and not k.startswith('fiber/')]
        report[n]={'prompt':brief,'characters':len(brief),'sha256':digest(zpath.read_bytes()),'includedFiles':len(paths),'goWithoutVendorAndTests':len(src),'sourceDirs':len({Path(k).parent for k in src}),'checks':checks}
        print(n,len(brief),len(src),checks,flush=True)
    put(OUT/'starters.json',json.dumps(report,ensure_ascii=False,indent=2)+'\n')
if __name__=='__main__':stage()
