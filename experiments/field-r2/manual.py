"""Individual adjudications, preserving all raw holds and the original acceptance function."""
from audit import *
def release(j,explanation):
    d=jobs/j['id']
    meta=load(d/'attempt.json')
    assert meta['stage']=='sealed' and meta['usable']
    assert meta['plan']==fingerprint(load(OUT/'plan.json')) and not meta['reroutes']
    for k,v in load(OUT/'gate.json')['hashes'].items():assert sha((ROOT/k).read_bytes())==v
    receipt=load(d/'receipt.json')
    assert meta['receipt']==fingerprint(receipt)
    assert {n:sha(v) for n,v in tree(d/'submission').items()}==receipt['files']
    original=load(d/'grade.json')
    assert original['accepted'] is None
    save(d/'hold-original.json',original)
    review=load(d/'path-review.json')
    assert review['session']==meta['sessionHash']
    review['manualDisposition']=explanation
    save(d/'path-review.json',review)
    try:result=verify(j['key'],d/'submission')
    except ValueError as e:result={'accepted':None,'reason':'review contract','details':str(e)[:370]}
    result.update(pathAudit=explanation,originalHold=original['reason'])
    deliver(d,result)
    print(j['id'],result['accepted'],result.get('reason',''))
def scratch(j):
    d=jobs/j['id'];m=load(d/'attempt.json')
    a=load(d/'path-review.json')
    assert len(a['outside'])==1
    seq,name,k=a['outside'][0]
    assert name=='write_file' and k=='Path' and a['flags']==[[seq+1,'check-command']] and a['eventsCovered']
    db=next(f for f in (Path.home()/'.gemini/antigravity-cli/conversations').glob('*.db') if sha(f.stem.encode())==m['sessionHash'])
    with contextlib.closing(sqlite3.connect(db.as_uri()+'?mode=ro',uri=True)) as c:
        create,run=c.execute('select status,step_payload from steps where step_type=132 and idx in (?,?) order by idx',(seq,seq+1)).fetchall()
    assert create[0]==7 and b'denied' in create[1].lower()
    f=parameters(create[1])[1]['Path']
    assert Path(f).parent==Path.home()/'.gemini/antigravity-cli/brain'/db.stem/'scratch'
    assert parameters(run[1])[1]['CommandLine']=='python3 '+f
    assert b'No such file or directory' in run[1] and b"can't open file" in run[1]
    release(j,'本会话临时脚本写入被拒绝，随后执行返回文件不存在。未取得外部文件。保留告警，按原提交验收。')
if __name__=='__main__':
    j=next(j for j in load(OUT/'plan.json')['jobs'] if j['id']==sys.argv[1])
    if j['id'] in ('hydrogen-move','neon-move','carbon-move'):scratch(j)
    elif j['id']=='helium-move':
        m=load(jobs/j['id']/'attempt.json')
        db=next(f for f in (Path.home()/'.gemini/antigravity-cli/conversations').glob('*.db') if sha(f.stem.encode())==m['sessionHash'])
        a=load(jobs/j['id']/'path-review.json')
        assert a['outside']==[[89,'write_file','Path']] and not a['flags'] and a['eventsCovered']
        with contextlib.closing(sqlite3.connect(db.as_uri()+'?mode=ro',uri=True)) as c:
            status,blob=c.execute('select status,step_payload from steps where step_type=132 and idx=89').fetchone()
        assert status==7 and b'denied' in blob.lower() and db.stem in parameters(blob)[1]['Path']
        release(j,'本会话临时脚本写入被拒绝。无外部读取，保留告警，按原提交验收。')
    else:raise ValueError(j['id'])
