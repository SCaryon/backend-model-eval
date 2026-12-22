"""Supplementary business check for submissions that changed an existing test.
Leave the original submission intact. A separate directory contains the same production
code with the frozen regression tests and hidden checks. No verdict is awarded on a
repaired or rewritten answer.
"""
from grade import *
def protected(key,src):
    old=readzip(SRC/(key+'.zip'))
    data=tree(src)
    assert key in ('S','M','L')
    files=sorted(n for n in old.keys()|data.keys() if old.get(n)!=data.get(n))
    modified=[n for n in files if n in old and n.endswith('_test.go')]
    assert modified
    assert not [n for n in files if (n in old and not n.endswith('.go')) or n.startswith(('vendor/','internal/replaycheck/')) or n.startswith('cmd/statement/') and not n.endswith('_test.go')]
    pristine={n:b for n,b in data.items() if not n.endswith('_test.go')}
    pristine.update({n:b for n,b in old.items() if n.endswith('_test.go')})
    pristine['internal/replaycheck/probe_test.go']=(OUT/'probe.go.txt').read_bytes()
    with tempfile.TemporaryDirectory(prefix='r2-contract-') as base:
        def run(pair):
            name,inputs=pair
            p=Path(base)/name
            unpack(inputs,p)
            return diagnose.test(p)
        with ThreadPoolExecutor(max_workers=2) as pool:
            hidden,submitted=pool.map(run,[('frozen',pristine),('original',data)])
    cases={k:v for k,v in hidden['cases'].items() if '/replaycheck/' in k}
    repair=hidden['passed'] and len(cases)==4 and all(v=='pass' for v in cases.values())
    result=dict(task=key,files=files,tests=[n for n in files if n.endswith('_test.go') and n not in old],
                diagnosisFile=bool(data.get('DIAGNOSIS.md',b'').strip()),repair=repair,regression=submitted['passed'],
                checks={'repair':hidden,'submitted':submitted},accepted=False,reason='protected regression file changed',
                contract=modified,unscorableAt='protected',witnessed=None)
    return result
def check(name):
    from checkin import fingerprint,deliver
    d=B/'jobs'/name
    m=load(d/'attempt.json')
    assert m['usable'] and m['plan']==fingerprint(load(OUT/'plan.json'))
    receipt=load(d/'receipt.json')
    assert fingerprint(receipt)==m['receipt']
    assert {n:sha(b) for n,b in tree(d/'submission').items()}==receipt['files']
    for k,v in load(OUT/'gate.json')['hashes'].items():assert sha((ROOT/k).read_bytes())==v
    previous=load(d/'grade.json')
    assert previous['reason']=='review contract'
    save(d/'contract-original.json',previous)
    result=protected(m['key'],d/'submission')
    result.update(originalHold=previous,pathAudit=previous.get('pathAudit'))
    print(name,result['contract'],result['repair'],result['regression'],flush=True)
    deliver(d,result)

def documentation(src):
    # README is outside all four Go modules and is not a protected driver or schema.
    # An appended link to a submitted delivery note is allowed on this ticket.
    import re
    original=readzip(SRC/'move.zip')
    candidate=tree(src)
    assert candidate['README.md'].startswith(original['README.md'].rstrip())
    suffix=candidate['README.md'][len(original['README.md'].rstrip()):].decode()
    refs=re.findall(r'\[[^\]]+\]\(([a-zA-Z0-9_./-]+\.md)\)',suffix)
    assert refs and all(n not in original and n in candidate for n in refs)
    assert all(n.endswith('.go') or candidate.get(n)==v for n,v in original.items() if n!='README.md')
    with tempfile.TemporaryDirectory(prefix='docs-review-') as tmp:
        d=Path(tmp)
        unpack({**candidate,'README.md':original['README.md']},d)
        assert {n for n,b in tree(d).items() if candidate.get(n)!=b}=={'README.md'}
        out=verify('move',d)
    out['files']=sorted(out['files']+['README.md'])
    out['documentationReview']='原 README 末尾只追加交付说明链接。此工单允许补充交付说明，脚本、驱动、原测试均未改变。单独使用冻结的 README 核对，其余文件保持原样。'
    out['linkedDocuments']=refs
    return out
def docs_review(name):
    from checkin import fingerprint,deliver
    d=B/'jobs'/name
    m=load(d/'attempt.json')
    assert m['key']=='move' and m['usable'] and m['plan']==fingerprint(load(OUT/'plan.json'))
    manifest=load(d/'receipt.json')
    assert fingerprint(manifest)==m['receipt']
    assert {n:sha(b) for n,b in tree(d/'submission').items()}==manifest['files']
    for k,v in load(OUT/'gate.json')['hashes'].items():assert sha((ROOT/k).read_bytes())==v
    previous=load(d/'grade.json')
    assert previous['reason']=='review contract' and previous['details']=="protected inputs changed ['README.md']"
    save(d/'contract-original.json',previous)
    result=documentation(d/'submission')
    result.update(originalHold=previous,pathAudit=previous['pathAudit'])
    print(name,result['accepted'],[x.get('failure','ok')[:140] for x in result['checks']['repair']['profiles']],flush=True)
    deliver(d,result)


if __name__=='__main__':
    for jid in sys.argv[1:]:
        if jid.endswith('-move'):docs_review(jid)
        else:check(jid)
