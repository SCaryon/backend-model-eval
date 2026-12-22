"""Backtest our own independent reproduction tests without any model calls."""
from scales import *
def sample(t):
    d=LAB/'witness'/t
    with zipfile.ZipFile(OUT/'starters'/(t+'.zip')) as z:z.extractall(d)
    path=d/'cmd/statement/incident_test.go'
    put(path,(HERE/'witness.go.txt').read_bytes())
    results={}
    for mask in ('000','111','100','010','001','110','101','011'):
        broken(d,mask)
        p=run(d,'go','test','-json','-count=1','-trimpath','./cmd/statement',required=False)
        tests={e['Test']:e['Action'] for line in p.stdout.splitlines() if line.startswith('{') and (e:=json.loads(line)).get('Test') and e['Action'] in ('pass','fail','skip')}
        if len(tests)!=4:raise ValueError((p.stdout[-520:],p.stderr[:400]))
        results[mask]=tests
        assert tests['TestOrdinaryStatement']=='pass'
        expected=[name for i,name in enumerate(['TestShortInterval','TestPeriodWithContinuation','TestRejectedBatch']) if mask[i]=='1']
        assert set(expected)=={n for n,x in tests.items() if x=='fail'},(mask,expected,tests,p.stdout[-620:])
    return results
if __name__=='__main__':
    with ThreadPoolExecutor(max_workers=3) as ex:
        rows=dict(zip(tiers,ex.map(sample,tiers)))
    assert rows['S']==rows['M']==rows['L']
    save(OUT/'diagnosis-controls.json',rows)
    put(OUT/'witness.go.txt',(HERE/'witness.go.txt').read_bytes())
    print('controlled receipts match in each tier, all 24 variants checked')
