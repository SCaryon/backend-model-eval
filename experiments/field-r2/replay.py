"""Offline replay. Run from the project or the unzipped evidence package."""
from grade import *
import argparse
def unpack_submission(job_id,folder):
    plans=load(OUT/'plan.json')
    job=next(j for j in plans['jobs'] if j['id']==job_id)
    e=OUT/'evidence'/job_id
    receipt=load(e/'receipt.json')
    old=SRC/(job['key']+'.zip')
    assert sha(old.read_bytes())==receipt['request']['archive']
    original=readzip(old)
    assert sha((e/'changes.zip').read_bytes())==receipt['delta']
    delta=readzip(e/'changes.zip')
    assert receipt['sha256']=={n:sha(b) for n,b in delta.items()}
    for n in receipt['deleted']:del original[n]
    original.update(delta)
    assert not any(Path(n).is_absolute() or '..' in Path(n).parts for n in original)
    unpack(original,folder)
    return job,load(e/'grade.json')
def compare(jid,execute):
    with tempfile.TemporaryDirectory(prefix='checkout-') as tmp:
        root=Path(tmp)
        job,record=unpack_submission(jid,root)
        if not execute:
            print(jid,'hashes OK',record.get('accepted'));return
        if record['accepted'] is None:raise ValueError('not a scored delivery')
        if record.get('documentationReview'):
            from contract import documentation
            current=documentation(root)
        elif record.get('contract'):
            from contract import protected
            current=protected(job['key'],root)
        else:current=verify(job['key'],root)
        keys=['accepted','repair','regression','witnessed','unscorableAt','cases']
        match=all(record.get(k)==current.get(k) for k in keys)
        print(json.dumps({'id':jid,'matches':match,'actual':current},ensure_ascii=False,indent=2))
        if not match:raise SystemExit(1)
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('name',help='job ID such as neon-IM-D, or all')
    parser.add_argument('--run',action='store_true',help='re-run offline Docker verification, no model calls')
    args=parser.parse_args()
    for jid in (sorted(p.name for p in (OUT/'evidence').iterdir() if p.is_dir()) if args.name=='all' else [args.name]):
        compare(jid,args.run)
