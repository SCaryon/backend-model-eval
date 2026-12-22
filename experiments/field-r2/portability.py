"""Independent explanation for the diagnostic 'not portable' flag. Does not update any grade."""
from analyze import *
import diagnose
from grade import tree
def recheck(j):
    d=jobs/j['id']
    dest=OUT/'supplement'/(j['id']+'.json')
    if not (d/'grade.json').is_file() or dest.exists():return
    g=load(d/'grade.json')
    if g.get('unscorableAt')!='clean':return
    a=g['checks']['clean']
    print(j['id'],'reference failed',[k.split('/')[-1] for k,v in a['cases'].items() if v=='fail'],flush=True)
    orig=readzip(SRC/(j['key']+'.zip'))
    candidate=tree(d/'submission')
    graft={n:b for n,b in candidate.items() if n not in orig and (n.endswith('_test.go') or 'testdata' in Path(n).parts)}
    with tempfile.TemporaryDirectory(prefix='portability-') as work:
        root=Path(work)
        unpack(orig,root)
        subprocess.run(['git','apply',OUT/'repair.diff'],cwd=root,check=True)
        # Both forms denote the same instant. Only change the zone representation.
        f=root/diagnose.ROOTS[0]
        before=f.read_text()
        prefix,body=before.split('func ParseDateTime(',1)
        assert 'return t, nil' in body
        put(f,prefix+'func ParseDateTime('+body.replace('return t, nil','return t.UTC(), nil',1))
        unpack(graft,root)
        result=diagnose.test(root)
    hits=cross(g)
    save(dest,dict(scored=False,job=j['id'],gradeSha=sha((d/'grade.json').read_bytes()),
                   experiment='仅将参考解中带时区的返回值从 t 变为 t.UTC()。不改模型和正式验收。',
                   originalFailures=[k for k,v in a['cases'].items() if v=='fail'],utcReference=result,
                   matchesOnOriginal=hits,countOnOriginal=sum(bool(v) for v in hits.values())))
    print(j['id'],'UTC',result['passed'],'cases',sum(bool(v) for v in hits.values()),flush=True)
if __name__=='__main__':
    with ThreadPoolExecutor(max_workers=2) as pool:list(pool.map(recheck,load(OUT/'plan.json')['jobs']))
