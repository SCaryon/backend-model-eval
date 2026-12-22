"""Validate prior human dispositions and calibration controls before issuing assignments."""
from pack import *
from archive_reviews import records
from datetime import datetime,timezone
def collect_sizes():
    sizes={}
    for k in KEYS:
        with tempfile.TemporaryDirectory(dir=LAB) as tmp:
            inp=readzip(SRC/(k+'.zip'));d=Path(tmp)
            assert inp['TASK.md']==base(k)['TASK.md']
            unpack(inp,d)
            entries=json.loads(subprocess.check_output([Path(os.environ['IM_OLD'])/'count',d]))
            sizes[k]=dict(code=sum(t['code'] for t in entries.values()),files=len(entries),packages=len({Path(n).parent for n in entries}),modules=len([n for n in inp if Path(n).name=='go.mod' and not n.startswith(('vendor/','third_party/'))]))
            if k in ('S','M','L'):
                ref=load(OUT/'controls'/(k+'.json'));assert ref['code']==sizes[k]['code']
                sizes[k]['replayFiles']=len(ref['replayFiles'])
    print(sizes);save(OUT/'inventory.json',sizes)
def check_controls():
    C=OUT/'controls'
    for k in ('S','M','L'):
        a=load(C/(k+'.json'))
        assert a['archive']==sha((SRC/(k+'.zip')).read_bytes())
        checks=a['controls']
        for i in range(8):
            flags=f'{i:03b}'
            for bit,(test,public) in zip(flags,[('TestFractions','TestShortInterval'),('TestContinuation','TestPeriodWithContinuation'),('TestPartnerFailure','TestRejectedBatch')]):
                assert checks[flags][test]==checks[flags][public]==('fail' if bit=='1' else 'pass')
        assert checks['message']['TestPartnerFailure']==checks['order']['TestContinuation']=='fail'
        assert all(v=='pass' for v in checks['canonical'].values())
    c=load(C/'S-fixture.json')
    assert c['witnessed']==3 and c['repair'] and c['regression']
    for k in ('IM-B','IM-D'):
        a=load(C/(k+'.json'))
        for version in ('good','good-alternate','good-second-seed'):
            assert len(a[version])>=14 and all(t=='pass' for t in a[version].values())
        for variant,name in [('partial-write','unknown'),('list-only','target-only'),('local-high','confirmed')]:
            assert a[variant][name]=='fail'
    legacy=load(C/'move-legacy.json')
    assert legacy['archive']==sha((SRC/'move.zip').read_bytes()) and legacy['exit']==0
    assert sum('"seq":1' in s for s in legacy['output'])==2
    a=load(C/'move.json')
    assert len(a['solutions'])==9 and all(r['pass'] and r['observed']['overlappedTicks']>0 for r in a['solutions'].values())
    assert a['solutions']['delta-517']['observed']['eastCatchupTicks']==1
    assert a['solutions']['delta-8193']['observed']['eastCatchupTicks']>1
    assert [k for k,r in a['matrix'].items() if r['pass']]==['1111'] and len(a['matrix'])==16
    assert len(a['faults'])==6 and not any(r['pass'] for r in a['faults'].values())
    for k in ('IM-B','IM-D','move'):
        assert load(C/('docker-'+k+'.json'))['accepted']
    mock=load(C/'mock-run.json')
    assert mock['runner']==sha((HERE/'batch.mjs').read_bytes()) and mock['identicalArchives']==24
def approve():
    check_controls()
    reviews=records()
    catalog={row['key']:row['sha'] for row in load(OUT/'catalog.json')['profiles']}
    names=sys.argv[1:]
    assert len(names)==3 and len({n.split('-')[0] for n in names})==3
    inputs={}
    for name in names:
        r=[x for x in reviews if x['tag']==name.split('-')[0]][-1]
        assert r['name']==name and r['code']==0 and r['unchanged'] and r['tools']['read_file']>0
        for k,v in r['inputs'].items():
            assert v['archive']==catalog[k]==sha((SRC/(k+'.zip')).read_bytes())
            inputs[k]=v['archive']
        for f,v in r['verifier'].items():
            p=HERE/f if f=='accept.py' else OUT/f
            assert sha(p.read_text().strip().encode())==v,f
    assert inputs==catalog
    for n in ('diagnose.py','probe.go.txt'):
        assert (OUT/n).read_bytes()==(HERE/n).read_bytes()
    assert not (OUT/'plan.json').exists()
    subprocess.run(['node','--test','experiments/repo-triage/sandbox.test.mjs'],check=True)
    files=[HERE/n for n in ['batch.mjs','grade.py','diagnose.py','accept.py','pack.py','checkin.py']]
    files += [ROOT/file for file in ['experiments/repo-triage/sandbox.mjs','v191/runner/lib.mjs','v191/runner/metadata.mjs','v191/runner/plan.mjs','v191/runner/isolation.mjs','v191/medium/flags.json','v191/medium/plan.mjs']]
    files += [OUT/n for n in ['catalog.json','inventory.json','probe.go.txt','im-check.go.txt','repair.diff','witness.go.txt','diagnose.py','reviews/records.json']]
    files += sorted((OUT/'controls').glob('*.json'))
    hashes={f.relative_to(ROOT).as_posix():sha(f.read_bytes()) for f in files}
    save(OUT/'gate.json',dict(approved=True,at=datetime.now(timezone.utc).isoformat(),checked=names,unresolved=[],
         inputs=inputs,hashes=hashes,rules={
           'AC':'同一交付业务验收全通过，且原回归和提交内测试通过。评测环境异常、客户端出错、变更受保护文件或会话身份异常先单列复核。禁止回传失败信息重写。',
           'S/M/L':'4 项协议检查和原回归。测试覆盖三个根因的独立回放数另列。测试不具备移植条件时记待核。附加回放工具源文件、非标准返回码按个案复核。',
           'IM-B/D':'14 项外部接口检查，业务与自测在两个独立环境运行。',
           'move':'原有客户端及 517、2049、8193 三次并发场景全部通过。按每档首次失败记实际到达的阶段。',
           'evidence':'另列提交的测试、定位记录、修改范围、耗时，不按改动行数或用时决定 AC。只比较三组业务，不按六道独立工单外推。'}))
    print('ready',names)
if __name__=='__main__':
    if sys.argv[1:]==['check']:collect_sizes();check_controls()
    else:approve()
