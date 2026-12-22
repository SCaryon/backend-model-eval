"""Counterfactual only. Run the superseded observer on the same compiled Go source."""
from replay import *
from concurrent.futures import ThreadPoolExecutor
def compare_previous(name):
    evidence=OUT/'evidence'/name
    dest=OUT/'supplement'/(name+'-previous.json')
    if dest.exists() or not (evidence/'grade.json').exists():return
    original=load(evidence/'grade.json')
    if original['accepted'] is None:return
    with tempfile.TemporaryDirectory(prefix='paired-') as tmp:
        base=Path(tmp)
        job,record=unpack_submission(name,base/'source')
        data=tree(base/'source')
        old=readzip(SRC/'move.zip')
        assert all(data[n]==v for n,v in old.items() if (not n.endswith('.go') or n.startswith('third_party/')) and not (record.get('documentationReview') and n=='README.md'))
        masked={n:v for n,v in data.items() if n in old or (n.endswith('.go') and not n.endswith('_test.go'))}
        unpack(masked,base/'clean')
        previous=OUT/'examples/accept-before.py'
        verifier=previous.read_text().split("if __name__==")[0]+"""
print(json.dumps(exercise(dict.fromkeys(ROLES,''),517,7,True,True),ensure_ascii=False))
"""
        result=container(base/'clean','''mkdir -p /tmp/lab/bin
for app in chat ops relay views;do
  ( cd "$app" && go build -trimpath -o /tmp/lab/bin/"$app" . )
done
python3 -B -I -''',verifier)
        assert result.returncode==0,result.stderr[-370:]
        outcome=json.loads(result.stdout.splitlines()[-1])
    before=record['checks']['repair']['profiles'][0]
    save(dest,dict(scored=False,job=name,observerBefore=sha(previous.read_bytes()),
          observerAfter=sha((HERE/'accept.py').read_bytes()),receipt=sha((evidence/'receipt.json').read_bytes()),
          experiment='同一份已交付代码在修订回切假设前后的 517 条场景对照。仅作事后审计，未替换正式结果。',prior=outcome,frozen=before))
    print(name,outcome.get('failure','pass'),before.get('failure','pass'),flush=True)
if __name__=='__main__':
    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(compare_previous,[j['id'] for j in load(OUT/'plan.json')['jobs'] if j['key']=='move']))
