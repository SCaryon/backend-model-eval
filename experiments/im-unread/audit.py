"""Freeze the visible information and validate the sample patch, including its regression test."""
from experiment import *

CELLS=('A','B','C','D')
docnames=('TASK.md','BOUNDS.md','incident.json')
def layout(g):return 'compact' if g in 'AB' else 'original'
def prep():
    (WORK/'bin').mkdir(exist_ok=True)
    out={}
    before=WORK/'original/before'
    compact=WORK/'compact/before'
    for side in ['before','after']:
        a=(WORK/'original'/side/CORE).read_text()
        b=(WORK/'compact'/side/CORE).read_text()
        entry='func (c *Conversation) doUnreadCount('
        assert a[a.index(entry):]==b[b.index(entry):]
    for g in CELLS:
        visible=WORK/'visible'/g
        src=WORK/layout(g)/'before'
        if not visible.exists():shutil.copytree(src,visible)
        prompt=(HERE/'business.md').read_text()
        if g in 'AC':prompt+='\n'+(HERE/'technical.md').read_text()
        save(visible/'TASK.md',prompt)
        for name in docnames[1:]:
            save(visible/name,(HERE/('bounds.md' if name=='BOUNDS.md' else name)).read_bytes())
        all_source={str(p.relative_to(visible)):sha(p.read_bytes()) for p in files(visible) if str(p.relative_to(visible)) not in docnames}
        original={str(p.relative_to(src)):sha(p.read_bytes()) for p in files(src)}
        assert all_source==original
        assert not any('offline_blackbox' in k or k.endswith(('diff','patch')) for k in all_source)
        prose='\n'.join((visible/k).read_text() for k in docnames)
        if g in 'BD':
            assert not any(s in prose for s in [CORE,PKG,'doUnreadCount','doReadDrawing','maxSeqRecorder','HasReadSeq','TestOffline','677'])
        out[g]={'starter':digest(src),'brief':sha(prompt.encode()),'tree':digest(visible),
            'bounds':sha((visible/'BOUNDS.md').read_bytes()),'log':sha((visible/'incident.json').read_bytes()),'shape':layout(g)}
        # Both shapes must preserve the same public work order and the same verifier.
        assert (visible/'go.mod').read_bytes()==(before/'go.mod').read_bytes()
    for k in ['bounds','log']:assert len({out[g][k] for g in CELLS})==1
    for a,b in [('A','B'),('C','D')]:
        assert out[a]['starter']==out[b]['starter'] and out[a]['brief']!=out[b]['brief']
    for a,b in [('A','C'),('B','D')]:
        assert out[a]['brief']==out[b]['brief'] and out[a]['starter']!=out[b]['starter']
    paths=[p for p in files(HERE) if p.suffix in ['.md','.txt','.py','.json'] and '__pycache__' not in p.parts and p.name not in ['report.py','bundle.py']]
    manifest={'cells':out,'image':IMAGE,'checks':names,'mutants':failures,'inputs':PIN,'programs':{p.name:sha(p.read_bytes()) for p in paths}}
    dump(WORK/'freeze.json',manifest)
    print('FROZEN',sha((WORK/'freeze.json').read_bytes()),flush=True)
def regression(shape):
    test='desktop_badge_test.go'
    for side in ['before','single','after']:
        origin='after' if side=='after' else 'before'
        path=WORK/'regression'/shape/side
        if not path.exists():shutil.copytree(WORK/shape/origin,path)
        if side=='single':
            for p,src in variant(shape,'single').items():save(path/p,src)
        save(path/PKG/test,(HERE/'regression.go.txt').read_bytes())
        binary=shape+'-example-'+side
        build=box(path,['go','test','-c','-o','/bins/'+binary,'./'+PKG])
        assert build['returncode']==0,build
        r=box(None,['/bins/'+binary,'-test.v','-test.run=^TestDesktopBadgeAfterMobileRead$'],run=True)
        dump(WORK/'regression-logs'/(binary+'.json'),r)
        assert r['returncode']==int(side=='before'),r
        expected='A=0 total=2' if side=='before' else 'A=3 total=5'
        assert expected in r['output'],r
        print(binary,expected,flush=True)
def coverage(shape):
    path=WORK/'regression'/shape/'single'
    bin=shape+'-coverage'
    build=box(path,['go','test','-coverpkg=./...','-covermode=count','-c','-o','/bins/'+bin,'./'+PKG],340)
    assert build['returncode']==0,build
    r=box(None,['/bin/sh','-ec','/bins/'+bin+' -test.run=^TestDesktopBadgeAfterMobileRead$ -test.coverprofile=/tmp/cover && cat /tmp/cover'],run=True)
    assert r['returncode']==0,r
    hit={}
    for line in r['output'].splitlines():
        if not line.startswith(MOD+'/'):continue
        loc,stmts,n=line.split()
        file=loc[len(MOD)+1:].split(':')[0]
        if int(n)>0 and int(stmts)>0:hit[file]=hit.get(file,0)+int(stmts)
    assert CORE in hit and 'pkg/db/conversation_model.go' in hit
    dump(WORK/'coverage'/(shape+'.json'),{'files':hit,'packages':sorted({str(Path(s).parent) for s in hit})})
    print('COVER',shape,len(hit),len(set(str(Path(x).parent) for x in hit)),flush=True)
def suite(shape):
    regression(shape)
    coverage(shape)
if __name__=='__main__':
    if 'prep' in sys.argv:prep()
    else:
        with cf.ThreadPoolExecutor(max_workers=2) as pool:list(pool.map(suite,['compact','original']))
