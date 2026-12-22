"""Non-scoring independent CLI check, run on unchanged submissions in temporary offline containers."""
from isolate import *
import re
def demo(role,family):
    with tempfile.TemporaryDirectory(dir='/private/tmp',prefix='repeat-') as t:
        root=Path(t)
        src=BASE/family/'submission'
        assert files(src)==load(BASE/family/'receipt.json')['files']
        stage=root/'stage';shutil.copytree(src/role,stage)
        for f in [stage,*stage.rglob('*')]:f.chmod(0o755 if f.is_dir() else 0o644)
        a={'op':'split','id':'Z','items':{'A':3},'versions':{r:2 for r in ROLES}}
        start=[a] if role!='stock' else [{'op':'restock','items':{'A':3}},a]
        if role=='dispatch':
            start.append({'op':'ship','id':'Z','key':'first','items':{'A':1}})
            nextop={'op':'stop','id':'Z','key':'rest'}
        else:
            start.append({'op':'apply','id':'Z','event':{'key':'rest','kind':'stop','items':{'A':2}}})
            nextop={'op':'apply','id':'Z','event':{'key':'first','kind':'ship','items':{'A':1}}}
        end=[nextop,{'op':'get','id':'Z'}]
        for name,req in [('a',start),('b',end)]:
            (stage/(name+'.in')).write_text(''.join(json.dumps(x)+'\n' for x in req))
            (stage/(name+'.in')).chmod(0o644)
        cmd=r'''
set -eu
cd /stage
go build -buildvcs=false -trimpath -o /tmp/app .
cd /tmp
set +e
echo ONE
cat /stage/a.in /stage/b.in | timeout 10s ./app plain.json
echo RC=$?
echo FIRST
timeout 10s ./app resume.json < /stage/a.in
echo RC=$?
echo AGAIN
timeout 10s ./app resume.json < /stage/b.in
echo RC=$?
exit 0
'''
        args=['docker','run','--rm','--network','none','--read-only','--pull=never','--user','65532:65532','--cpus','2','--pids-limit','128','--memory','768m','--cap-drop','ALL','--security-opt','no-new-privileges','--tmpfs','/tmp:rw,exec,nosuid,nodev,size=512m,mode=1777','--mount',f'type=bind,src={stage},dst=/stage,readonly']
        for item in ['HOME=/tmp','GOMAXPROCS=2','GOPROXY=off','GOSUMDB=off','GOTOOLCHAIN=local','GOCACHE=/tmp/cache','GOWORK=off','CGO_ENABLED=0','GOENV=off']:args+=['-e',item]
        x=subprocess.run([*args,IMAGE,'sh','-c',cmd],capture_output=True,text=True,timeout=220)
        if x.returncode:raise Infra((x.returncode,x.stderr[-320:]))
        return dict(first=start,then=end,returnCodes=[int(v) for v in re.findall(r'^RC=(\d+)$',x.stdout,re.M)],stdout=x.stdout[:3000],stderr=x.stderr[:1400])
def perform(f):
    assert f in [m['family'] for m in plan['models']]
    with ThreadPoolExecutor(max_workers=3) as pool:
        info=dict(zip(ROLES,pool.map(lambda r:demo(r,f),ROLES)))
    put(BASE/f/'diagnostic.json',info)
    print(f,[(r,x['returnCodes'],x['stderr'][:120]) for r,x in info.items()],flush=True)
if __name__=='__main__':
    for family in sys.argv[1:]:perform(family)
