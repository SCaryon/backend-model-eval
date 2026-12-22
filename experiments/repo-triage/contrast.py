from scales import *
IM=ROOT/'output/多端未读-2x2'
def pair(k):
    dest=LAB/('im-'+k)
    if not dest.exists():
        with zipfile.ZipFile(IM/'starters'/(k+'.zip')) as z:z.extractall(dest)
    base=raw(dest)
    with zipfile.ZipFile(ROOT/'output/跨项目选题/starters/im.zip') as z:
        for f in ['TASK.md','docs/业务约定.md','BOUNDS.md']:base[f]=z.read(f)
    base.pop('incident.json',None)
    base['BOUNDS.md']+=b'\nDIAGNOSIS.md\n'+('请记录首次复现、根因与修复前后的回归证据。\n').encode()
    target=OUT/'starters'/('IM-'+k+'.zip')
    zipit(target,base)
    d=LAB/('check-im-'+k)
    with zipfile.ZipFile(target) as z:z.extractall(d)
    s=measure(d)
    save(OUT/('IM-'+k+'-inventory.json'),s)
    report={'archive':sha(target.read_bytes()),'task':sha(base['TASK.md']),'contract':sha(base['docs/业务约定.md'])}
    run(d,'go','build','-trimpath','./...')
    put(d/'internal/conversation_msg/acceptance_test.go',(IM/'verifier.go.txt').read_bytes())
    patch=IM/'patches'/('compact-single.diff' if k=='B' else 'full-single.diff')
    for phase in ['old','fixed']:
        if phase=='fixed':run(d,'git','apply',patch)
        log=run(d,'go','test','-json','-trimpath','-count=1','-run','^TestOffline$','./internal/conversation_msg',required=False)
        cases={t['Test'].split('/',1)[1]:t['Action'] for l in log.stdout.splitlines() if l.startswith('{') and (t:=json.loads(l)).get('Test','').startswith('TestOffline/') and t['Action'] in ('pass','fail')}
        if len(cases)!=10 or sum(v=='pass' for v in cases.values())!=(3 if phase=='old' else 10):raise ValueError((cases,log.stderr[:480],log.stdout[-550:]))
        report[phase]=cases
        print(k,phase,len(cases),list(cases.values()).count('pass'),flush=True)
    save(OUT/('IM-'+k+'-evidence.json'),report)
    return report
if __name__=='__main__':
    with ThreadPoolExecutor(max_workers=2) as ex:a,b=ex.map(pair,('B','D'))
    for key in ['task','contract','old','fixed']:assert a[key]==b[key]
