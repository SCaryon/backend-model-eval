"""Repeat the local comparison. Only run on the known calibration controls in this bundle."""
from pathlib import Path
import os,json,hashlib,tempfile,sys,subprocess,shutil
from concurrent.futures import ThreadPoolExecutor
HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
OUT=ROOT/'output/跨项目选题'
def sha(b):return hashlib.sha256(b).hexdigest()
def check():
    for line in (ROOT/'manifest.sha256').read_text().splitlines():
        h,k=line.split('  ',1)
        if sha((ROOT/k).read_bytes())!=h:raise ValueError(k)
def signature(out):
    h=json.loads((out/'history.json').read_text())
    def clean(x):
        if isinstance(x,dict):return {k:clean(v) for k,v in x.items() if k!='diagnosis'}
        if isinstance(x,list):return [clean(v) for v in x]
        return x
    summary=clean(h)
    for name in ('observations','starters','builds','candidates'):
        obj=json.loads((out/(name+'.json')).read_text())
        if name=='starters':
            for row in obj.values():row.pop('sha256')
        summary[name]=obj
    return summary
def main():
    if (ROOT/'manifest.sha256').is_file():check()
    if '--check' in sys.argv:
        print('File digests OK');return
    prior=signature(OUT)
    with tempfile.TemporaryDirectory() as t:
        d=Path(t)/'copy'
        # Work on isolated copies to keep both the archive and an existing worktree unchanged.
        for folder in ['experiments/backend-scope','.local/real19/work/ord4/before','.local/real19/work/exp4/before',
                       '.local/real19/source/ord4/before/internal/ocpp','.local/real19/source/ord4/after/internal/core',
                       '.local/real19/source/ord4/after/internal/ocpp/v16','.local/real19/pr']:
            shutil.copytree(ROOT/folder,d/folder)
        for f in [ROOT/'output/多端未读-2x2/starters/D.zip',ROOT/'v191/checks/ord4.go.txt',
                  *(ROOT/'.local/real19/source').glob('*/pin.json'),
                  *((ROOT/'.local/real19/source/exp4'/rev/'server/internal'/sub) for rev in ('before','after') for sub in ['adapter/http/backup_handler.go','usecase/importexport/backup_export.go'])]:
            target=d/f.relative_to(ROOT)
            target.parent.mkdir(exist_ok=True,parents=True)
            shutil.copyfile(f,target)
        job=d/'experiments/backend-scope'
        results=d/'output/跨项目选题';results.mkdir(exist_ok=True,parents=True)
        (results/'patches').mkdir()
        def run(name):
            subprocess.run([sys.executable,'-B',job/name],cwd=d,env={**os.environ,'TRIAL':t},check=True)
        run('screen.py')
        with ThreadPoolExecutor(max_workers=2) as ex:
            list(ex.map(run,['history.py','judge.py']))
        run('starters.py')
        actual=signature(results)
        if prior!=actual:
            raise ValueError('unexpected results: '+str([k for k in prior if prior[k]!=actual[k]]))
        print('REPRODUCED. Historical cases, controls, deployment matrices, source digests and short prompts match.')
if __name__=='__main__':main()
