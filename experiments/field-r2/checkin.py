"""Continuously grade newly sealed answers. Does not import or launch clients."""
from grade import *
from concurrent.futures import wait,FIRST_COMPLETED
import traceback
def fingerprint(a):
    return sha(json.dumps(a,ensure_ascii=False,separators=(',',':')).encode())
jobs=B/'jobs'
def deliver(d,a):
    tmp=d/'grade.tmp'
    save(tmp,a);tmp.replace(d/'grade.json')
def grade_one(job):
    d=jobs/job['id']
    meta=load(d/'attempt.json')
    gate=load(OUT/'gate.json')
    for k,v in gate['hashes'].items():assert sha((ROOT/k).read_bytes())==v,k
    plan=load(OUT/'plan.json')
    assert meta['stage']=='sealed' and meta['plan']==fingerprint(plan)
    request=load(d/'request.json')
    key=job['key']
    original=next(t for t in load(OUT/'catalog.json')['profiles'] if t['key']==key)
    assert request['scope']=='assessment-sandbox' and request['archive']==original['sha']
    assert request['promptHash']==sha((plan['policy']['declaration']+'\n\n'+original['prompt']).encode())
    receipt=load(d/'receipt.json')
    assert meta['receipt']==fingerprint(receipt)
    assert {n:sha(v) for n,v in tree(d/'submission').items()}==receipt['files']
    if not meta['usable']:
        deliver(d,dict(accepted=None,reason='no confirmed completion',failures=meta.get('failures',[])))
        return
    if meta['policyAlerts']:
        deliver(d,dict(accepted=None,reason='review tool usage'))
        return
    print(job['id'],'grading',flush=True)
    try:
        result=verify(key,d/'submission')
    except ValueError as e:
        result={'accepted':None,'reason':'review contract','details':str(e)[:360]}
    deliver(d,result)
    print(job['id'],'result',result.get('accepted'),result.get('repair'),result.get('regression'),result.get('witnessed'),result.get('reason'),flush=True)
def worker(j):
    d=jobs/j['id']
    try:grade_one(j)
    except Exception as e:
        print(j['id'],'review needed',str(e)[-390:],flush=True)
        put(d/'error.txt',traceback.format_exc()[-3000:])
        deliver(d,dict(accepted=None,reason='review environment',details=str(e)[-260:]))
def monitor():
    plan=load(OUT/'plan.json')
    scheduled=set()
    with ThreadPoolExecutor(max_workers=2) as pool:
        running={}
        while True:
            done=[t for t in running if t.done()]
            for t in done:t.result();running.pop(t)
            for j in plan['jobs']:
                d=jobs/j['id']
                if j['id'] in scheduled or (d/'grade.json').is_file() or not (d/'attempt.json').is_file():continue
                if load(d/'attempt.json')['stage']!='sealed':continue
                if len(running)>=2:break
                scheduled.add(j['id'])
                running[pool.submit(worker,j)]=j
            if not running and (B/'closed.json').exists():break
            if running:wait(running,timeout=4,return_when=FIRST_COMPLETED)
            else:time.sleep(4)
    print('finished',len(list(jobs.glob('*/grade.json'))))
if __name__=='__main__':
    if len(sys.argv)==1:monitor()
    else:
        for j in load(OUT/'plan.json')['jobs']:
            if j['id'] in sys.argv[1:]:worker(j)
