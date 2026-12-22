"""Grade sealed work as soon as each client exits. Never starts a model."""
from isolate import *
def main():
    names={p['family'] for p in plan['models']}
    r=load(BASE/'ref/grade.json')
    assert r['passed']==33 and r['tests'] and r['adapter']==sha((HERE/'isolate.py').read_bytes())
    waiting=set(names);futures={}
    deadline=time.monotonic()+46*60
    with ThreadPoolExecutor(max_workers=2) as pool:
        while waiting:
            for k in sorted(waiting):
                f=BASE/k/'attempt.json'
                if not f.is_file():continue
                a=load(f)
                if a['stage']!='sealed':continue
                waiting.remove(k)
                if not a['usable']:
                    print(k,'client did not produce a confirmed submission',flush=True)
                    continue
                print(k,'sealed, starting isolation',flush=True)
                futures[k]=pool.submit(evaluate,k)
            if waiting:
                if time.monotonic()>deadline:raise TimeoutError(sorted(waiting))
                time.sleep(3)
        for k,f in futures.items():
            try:f.result()
            except Exception as e:print(k,type(e).__name__,str(e)[:750],flush=True);raise
if __name__=='__main__':main()
