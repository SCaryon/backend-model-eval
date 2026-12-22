"""Collect grades and answer snapshots, excluding host logs, agent traces and dependencies."""
import json, hashlib, zipfile
from run import here,work,Path
from grade_medium import verify,root
verify()
dest=here/'medium'
dest.mkdir(exist_ok=True)
def read(p):return json.loads(p.read_text())
def write(p,a):p.write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n')
plan=read(root/'plan.json')
write(dest/'plan.json',plan)
for model in plan['models']:
    name=model['family']
    d=root/'jobs'/name
    out=dest/name
    out.mkdir(exist_ok=True)
    a=read(d/'attempt.json')
    if a['stage']!='sealed':continue
    if not a.get('usable') or a.get('policyAlerts'):
        print(name,'excluded from export, review attempt.json')
        continue
    receipt=read(d/'receipt.json')
    info={k:a.get(k) for k in ['model','identity','observed','ms','stage','usable','started','ended','denied','failures','policyAlerts','reroutes','timeout','receipt','usage']}
    if 'isolation' in a:info['isolation']=a['isolation']
    info['files']={}
    with zipfile.ZipFile(out/'submission.zip','w',zipfile.ZIP_DEFLATED) as z:
        for n,h in receipt['files'].items():
            if n.startswith('vendor/') or n in ['PRD.md','TASK.md','BOUNDS.md','go.mod','go.sum']:continue
            data=(d/'submission'/n).read_bytes()
            assert hashlib.sha256(data).hexdigest()==h
            info['files'][n]=h
            z.writestr(n,data)
    info['excludedCount']=len(receipt['other'])
    info['missingCount']=len(receipt['missing'])
    info['compiled']=(d/'binary').exists()
    if info['compiled']:info['binaryHash']=hashlib.sha256(Path((d/'binary').read_text()).read_bytes()).hexdigest()
    if (d/'test.log').exists():
        lines=(d/'test.log').read_text().splitlines()
        info['packages']=[x for x in lines if x.startswith(('ok ','ok\t','? ','FAIL\t')) and 'takeout.eval/' in x]
    write(out/'delivery.json',info)
    print(name,a['usable'],a['ms'],info['compiled'],info['excludedCount'],info['missingCount'])
    for phase in ['basic','late','takeover','performance','diagnostic/basic0','diagnostic/basic1','diagnostic/takeover0','diagnostic/takeover1']:
        path=d/(phase+'.json')
        if not path.exists():continue
        data=read(path)
        write(out/(phase.replace('/','-')+'.json'),data)
        print(phase,[k for k,v in data['checks'].items() if not v],[(r['passed'],r['p99ms'],r['p95ms']) for r in data['metrics'].get('rounds',[])])
