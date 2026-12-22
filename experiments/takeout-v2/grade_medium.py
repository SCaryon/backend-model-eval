"""Start after batch dispatch. Process sealed work only. Serialize load tests."""
import hashlib, json, subprocess, sys, time, concurrent.futures
from run import here, work, Path
root=work/'medium'
plan=json.loads((root/'plan.json').read_text())
def verify():
    for name,h in plan['policy']['gate'].items():
        assert hashlib.sha256((here/name).read_bytes()).hexdigest()==h, name
def run(d,label,args):
    verify()
    with (d/(label+'.log')).open('w') as f:
        code=subprocess.call([sys.executable,'-B','-u',*args],cwd=here,stdout=f,stderr=subprocess.STDOUT)
    print(time.strftime('%T'),d.name,label,code,flush=True)
    return code
def grade(d):
    attempt=json.loads((d/'attempt.json').read_text())
    if not attempt.get('usable') or attempt.get('policyAlerts'):
        print(d.name, 'excluded from grading, review attempt.json', flush=True)
        return
    sub=d/'submission'
    if not (sub/'cmd/server').is_dir():
        print(d.name,'no entry',flush=True)
        return
    if not (d/'binary').exists():
        script="from pathlib import Path; import build,sys; p=Path(sys.argv[1]); (p/'binary').write_text(str(build.build(p/'submission')))"
        if run(d,'build',['-c',script,str(d)]):return
    binary=Path((d/'binary').read_text())
    for phase in ['basic','late','takeover']:
        check(d,binary,phase)
    if not (d/'test.log').exists():run(d,'test',['dev.py',str(sub)])
    return binary
def check(d,binary,phase):
    dest=d/(phase+'.json')
    if dest.exists():return
    if not run(d,phase,['run.py','candidate:'+phase+':'+str(binary)]):
        dest.write_bytes((binary.parent/('candidate-'+phase+'.json')).read_bytes())
        a=json.loads(dest.read_text())
        print(d.name,phase,[k for k,v in a['checks'].items() if not v],flush=True)
if __name__=='__main__':
    verify()
    jobs=[root/'jobs'/j['id'] for j in plan['jobs']]
    end=time.time()+2850
    pending={}
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        while len(pending)<len(jobs) and time.time()<end:
            for d in jobs:
                if d in pending:continue
                if json.loads((d/'attempt.json').read_text())['stage']=='sealed':
                    pending[d]=pool.submit(grade,d)
            if (root/'closed.json').exists() and len(pending)<len(jobs):
                if any(d not in pending and json.loads((d/'attempt.json').read_text())['stage']=='sealed' for d in jobs):continue
                break
            time.sleep(3)
    for d,f in pending.items():
        binary=f.result()
        if binary:check(d,binary,'performance')
