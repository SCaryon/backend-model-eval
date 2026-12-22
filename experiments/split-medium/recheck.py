"""Check an extracted reviewer archive, optionally rerunning the isolated business checks without a model."""
from pathlib import Path
import sys,tempfile,json,subprocess,shutil,hashlib,zipfile
ROOT=Path(__file__).resolve().parent
load=lambda f:json.loads(f.read_text())
sha=lambda s:hashlib.sha256(s).hexdigest()
def check():
    for line in (ROOT/'manifest.sha256').read_text().splitlines():
        digest,n=line.split('  ',1)
        if sha((ROOT/n).read_bytes())!=digest:raise ValueError(n)
    cases=load(ROOT/'results.json')['cases']
    assert len(cases)==4
    assert len(set(c['sessionHash'] for c in cases if c.get('sessionHash')))==len([c for c in cases if c.get('sessionHash')])
    with tempfile.TemporaryDirectory() as t:
        root=Path(t)
        base=root/'.local/split-medium-01'
        base.mkdir(parents=True)
        shutil.copytree(ROOT/'experiments',root/'experiments')
        shutil.copyfile(ROOT/'plan.json',base/'plan.json')
        with zipfile.ZipFile(ROOT/'starter.zip') as z:z.extractall(base/'starter')
        assert sha((ROOT/'starter.zip').read_bytes())==load(ROOT/'plan.json')['archive']
        for c in cases:
            if c.get('grade') is None:continue
            k=c['key'];e=ROOT/'evidence'/k
            assert c['identity']=='matched' and c['effort']=='medium' and c['observed']==[c['requested']]
            shutil.copytree(e,base/k)
            g=load(e/'grade.json')
            assert len(g['runs'])==33 and c['grade']==sum(r['pass'] for r in g['runs'])
            expect=load(e/'receipt.json')['files']
            b=base/k/'submission'
            assert {f.relative_to(b).as_posix():sha(f.read_bytes()) for f in b.rglob('*') if f.is_file()}==expect
            if '--rerun' in sys.argv:
                subprocess.run([sys.executable,'-B',root/'experiments/split-medium/isolate.py',k],cwd=root,check=True)
                x=load(base/k/'grade.json')
                results=lambda r:[(i['name'],i['seed'],i['pass']) for i in r['runs']]
                if results(x)!=results(g) or x['tests']!=g['tests']:raise RuntimeError('different result '+k)
            print(k,c['grade'],'of 33')
    print('Checked trial evidence.')
if __name__=='__main__':check()
