"""Read-only postflight for CLI path alerts. Never edit client settings or saved sessions.
Only read tool names and parameters of a submitted job identified by its hashed ID.
No model messages, tool responses or unrelated conversation payloads are exported.
"""
from checkin import *
import collections,re,sqlite3,contextlib
from urllib.parse import quote
def parameters(blob):
    m=re.search(rb'\x12.([a-z_0-9]{3,66})\x1a',blob[:450],re.S)
    if not m:raise ValueError('unknown tool record')
    i=m.end();n=0;shift=0
    while shift<=28:
        v=blob[i];i+=1
        n+=(v&127)<<shift
        if v<128:break
        shift+=7
    return m.group(1).decode(),json.loads(blob[i:i+n])
def inspect(job,meta):
    d=jobs/job['id']
    root=Path((d/'location').read_text())/'project'
    assert sha(str(root).encode())==meta['workspaceHash']
    canonical=root.resolve(strict=True)
    assert root.samefile(canonical)
    loc=Path.home()/'.gemini/antigravity-cli/conversations'
    dbs=[f for f in loc.glob('*.db') if sha(f.stem.encode())==meta['sessionHash']]
    assert len(dbs)==1 and dbs[0].stat().st_birthtime>=(B/'batch.lock').stat().st_mtime
    hits=collections.Counter();counts=collections.Counter()
    seen=[];outside=[];risky=[];commands=0
    success=collections.Counter()
    with contextlib.closing(sqlite3.connect(dbs[0].as_uri()+'?mode=ro',uri=True,timeout=4)) as conn:
        conn.execute('PRAGMA query_only=ON')
        for n,status,blob in conn.execute('SELECT idx,status,step_payload FROM steps WHERE step_type=132 ORDER BY idx'):
            name,args=parameters(blob)
            counts[name]+=1
            if status==3:success[name]+=1
            if re.search('web|knowledge|mcp|browser|url|invoke_subagent|memory',name,re.I):risky.append((n,name))
            if 'command' in name:
                commands+=1
                cmd=json.dumps(args,ensure_ascii=False)
                if re.search(r'\b(curl|wget|ssh|git\s+(clone|fetch|pull))\b|https?://|/Users/|\.gemini/|\.codex/|/assessment-(?!'+re.escape(root.parent.name.split('-')[1])+r')',cmd,re.I):
                    risky.append((n,'check-command'))
            for k,p in args.items():
                if not isinstance(p,str) or k.lower() not in ('file','path','directory','cwd','targetfile'):continue
                raw=Path(p)
                resolved=(root/raw).resolve()
                if not resolved.is_relative_to(canonical):
                    outside.append((n,name,k));continue
                relative=resolved.relative_to(canonical).as_posix()
                alias=raw.is_absolute() and not p.startswith(str(root)+'/') and p!=str(root)
                if alias:hits[status]+=1
                seen.append((n,name,relative,status,bool(alias)))
    alerts=collections.Counter(meta['policyAlerts'])
    matched=all(counts[k]>=v for k,v in meta['tools'].items())
    missing=alerts['check-path']-sum(hits.values())
    return dict(session=meta['sessionHash'],directoryIdentity=True,toolRecords=counts,completed=success,loggedAlerts=alerts,
                pathParameters=len(seen),validAliases=sum(hits.values()),outside=outside,flags=risky,eventsCovered=matched,
                paths=seen,cleared=bool(matched and missing<=0 and not outside and not risky and set(alerts)<=set(['check-path'])))
def go(j):
    d=jobs/j['id'];meta=load(d/'attempt.json')
    assert meta['usable'] and meta['stage']=='sealed'
    original=load(d/'grade.json')
    assert original.get('reason')=='review tool usage'
    audit=inspect(j,meta)
    save(d/'path-review.json',audit)
    if not audit['cleared']:
        print(j['id'],'inspect',audit['toolRecords'],audit['outside'][:2],audit['flags'][:2],flush=True)
        return
    save(d/'hold-original.json',original)
    print(j['id'],'verified',audit['validAliases'],'paths; running original acceptance',flush=True)
    # The normal watcher verified the plan, archives, instructions, event status and receipts.
    # Re-check hashes here, then run the very same frozen verification on the same files.
    for k,v in load(OUT/'gate.json')['hashes'].items():assert sha((ROOT/k).read_bytes())==v
    assert meta['plan']==fingerprint(load(OUT/'plan.json'))
    receipt=load(d/'receipt.json')
    assert meta['receipt']==fingerprint(receipt)
    assert {n:sha(v) for n,v in tree(d/'submission').items()}==receipt['files']
    try:result=verify(j['key'],d/'submission')
    except ValueError as e:result={'accepted':None,'reason':'review contract','details':str(e)[:370]}
    result.update(pathAudit='verified',originalHold=original['reason'])
    deliver(d,result)
    print(j['id'],result['accepted'],result.get('repair'),result.get('regression'),result.get('witnessed'),flush=True)
def supervise(job):
    try:go(job)
    except Exception as e:
        print(job['id'],'inspect environment',type(e).__name__,str(e)[-150:],flush=True)
        put(jobs/job['id']/'audit-error.txt',traceback.format_exc()[-3000:])
def watch():
    all_jobs=load(OUT/'plan.json')['jobs']
    seen=set()
    with ThreadPoolExecutor(max_workers=2) as pool:
        while True:
            for j in all_jobs:
                d=jobs/j['id'];p=d/'grade.json'
                if j['id'] in seen or not p.exists():continue
                seen.add(j['id'])
                if load(p).get('reason')=='review tool usage':pool.submit(supervise,j)
            if len(seen)==len(all_jobs) or (B/'closed.json').is_file() and len(seen)>=load(B/'closed.json')['sealed']:break
            time.sleep(3)
    print('reviewed',len(seen))
if __name__=='__main__':
    if len(sys.argv)==1:watch()
    else:
        for j in load(OUT/'plan.json')['jobs']:
            if j['id'] in sys.argv[1:]:supervise(j)
