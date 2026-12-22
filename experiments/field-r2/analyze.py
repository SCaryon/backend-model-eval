"""Postflight consistency, task-level receipts, reproducible evidence table."""
from checkin import *
from collections import Counter
from statistics import median
from evidence import all_done,basefiles
from difflib import SequenceMatcher
def code_scope(data,key,d):
    names=[n for n in data['files'] if n.endswith('.go') and not n.endswith('_test.go')]
    packages=set(str(Path(n).parent) for n in names)
    modules={Path(n).parts[0] if key=='move' else 'root' for n in names}
    plus=minus=0
    for n in names:
        old=basefiles(key).get(n,b'').splitlines(keepends=True)
        after=d/'submission'/n
        new=after.read_bytes().splitlines(keepends=True) if after.is_file() else []
        for kind,a,b,i,j in SequenceMatcher(None,old,new,autojunk=False).get_opcodes():
            if kind!='equal':
                plus+=j-i
                minus+=b-a
    return dict(plus=plus,minus=minus,codeFiles=len(names),packages=len(packages),modules=len(modules),testFiles=len(data['tests']))
def cross(result):
    checks=result['checks']
    if not all(k in checks for k in ('1','2','3','clean','submitted')):return {}
    out={}
    for k in ('1','2','3'):
        v=checks[k]
        matches=[n for n,s in v['cases'].items() if s=='fail' and v.get('failure')=='assertion' and all(checks[q]['cases'].get(n)=='pass' for q in ('submitted','clean'))]
        out[k]=matches
    return out
def collect(final=False):
    plan=load(OUT/'plan.json')
    gate=load(OUT/'gate.json')
    assert gate['at'].replace('+00:00','Z')[:19]<=plan['at'][:19]
    assert plan['policy']['gate']==fingerprint(gate)
    for k,v in gate['hashes'].items():assert sha((ROOT/k).read_bytes())==v,k
    rows=[];notes=load(OUT/'notes.json')
    for j in plan['jobs']:
        name=j['id'];key=j['key'];d=jobs/name
        if not (d/'grade.json').exists():continue
        g=load(d/'grade.json');m=load(d/'attempt.json')
        request=load(d/'request.json')
        if g['accepted'] is None:
            if final:print('pending',name,g.get('reason'))
            continue
        assert m['stage']=='sealed' and m['usable'] and m['requested']==j['model'] and m['started']>plan['at']
        assert request['scope']=='assessment-sandbox' and m['identity']=='matched' and not m['reroutes']
        assert request['archive']==gate['inputs'][key]
        assert m['plan']==fingerprint(plan) and request['declaration']==plan['policy']['declaration']
        assert meta_check(m)
        a=load(d/'path-review.json') if (d/'path-review.json').exists() else {}
        if m['policyAlerts']:
            assert a['session']==m['sessionHash'] and (a.get('cleared') or a.get('manualDisposition')),name
        entry=dict(**j,accepted=g['accepted'],repair=g['repair'],regression=g['regression'],contract=g.get('contract',[]),
                   diag=g['diagnosisFile'],witnessed=g.get('witnessed'),unscorableAt=g.get('unscorableAt'),
                   seconds=m['ms']/1000,started=m['started'],ended=m['ended'],tokens=(m.get('usage') or {}).get('total_tokens'),
                   tools=m['tools'],session=m['sessionHash'],workspace=m['workspaceHash'],prompt=request['promptHash'],
                   resolvedPaths=a.get('validAliases',0),review=a.get('manualDisposition'),
                   evidence='evidence/'+name,**code_scope(g,key,d))
        entry['business']=g['repair'] and g['regression']
        if key in ('S','M','L'):
            matches=cross(g)
            entry['separateMatches']=matches
            entry['verifiedCauses']=sum(bool(c) for c in matches.values()) if matches else None
            if g.get('witnessed') is not None:assert g['witnessed']==entry['verifiedCauses']
            if g.get('unscorableAt') and not g.get('contract'):
                clean=g['checks']['clean']
                entry['nonportableChecks']=[n for n,v in clean.get('cases',{}).items() if v=='fail']
        if key=='move':
            entry['scenarios']=[{'n':x['initial'],'passed':x['pass'],'failure':x.get('failure'),'events':x['events'],'observed':x['observed']} for x in g['checks']['repair']['profiles']]
        if key.startswith('IM-'):
            entry['failedChecks']=[k for k,v in g['cases'].items() if v!='pass']
        entry['note']=notes.get(name)
        rows.append(entry)
    if final:
        assert len(rows)==24 and len({x['id'] for x in rows})==24
        assert len({x['prompt'] for x in rows})==3
        assert len({x['session'] for x in rows})==len({x['workspace'] for x in rows})==24
        assert not {x['session'] for x in rows}.intersection(x['session'] for x in load(OUT/'reviews/records.json'))
        assert all(len({x['prompt'] for x in rows if x['key']==k})==1 for k in KEYS)
        assert all((OUT/x['evidence']/'grade.json').read_bytes()==(jobs/x['id']/'grade.json').read_bytes() for x in rows)
    summaries={}
    for m in plan['models']:
        family=m['family'];rr=[r for r in rows if r['family']==family]
        summaries[family]=dict(deliveries=len(rr),accepted=sum(x['accepted'] for x in rr),business=sum(x['business'] for x in rr),
              medianSeconds=round(median(x['seconds'] for x in rr),4) if rr else None,tests=sum(x['testFiles']>0 for x in rr),
              notes=sum(x['diag'] for x in rr if x['key']!='move'),totalTokens=sum(x['tokens'] or 0 for x in rr))
    if final:save(OUT/'results.json',dict(summary=summaries,rows=rows))
    return summaries,rows
def meta_check(m):
    return not any(any(token in t for token in ('search_web','read_url','read_knowledge','mcp','invoke_subagent','browser')) for t in m['tools'])
if __name__=='__main__':
    if '--final' in sys.argv:all_done()
    counts,rows=collect('--final' in sys.argv)
    print([(k,a['deliveries'],a['accepted'],a['business'],a['medianSeconds']) for k,a in counts.items()])
    for x in rows:
        if not x['accepted'] or x['unscorableAt']:print(x['id'],x['repair'],x['regression'],x.get('unscorableAt'),x.get('verifiedCauses'))
