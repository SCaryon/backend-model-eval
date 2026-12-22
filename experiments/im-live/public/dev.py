"""Local development aid. Run on the starter or your own code."""
import sqlite3,os,subprocess,sys,json
from pathlib import Path
ROOT=Path(__file__).resolve().parent
MODULES=('chat','relay','views','ops')
def boot(d,teams):
    d.mkdir(parents=True,exist_ok=False)
    for name in ('catalog','spool','east','west'):
        db=sqlite3.connect(d/(name+'.db'))
        db.executescript((ROOT/'schema'/(name+'.sql')).read_text())
        if name=='catalog':
            db.executemany("insert into tenants(team,zone) values(?,'east')",[(t,) for t in teams])
        db.commit()
        db.close()
def build(d,action='build'):
    env={**os.environ,'GOENV':'off','CGO_ENABLED':'1','GOPROXY':'off','GOSUMDB':'off','GOTOOLCHAIN':'local','GOWORK':'off'}
    d.mkdir(exist_ok=True,parents=True)
    for m in MODULES:
        cmd=['go','test','-count=1','./...'] if action=='test' else ['go','build','-trimpath','-o',str(d/m),'.']
        subprocess.run(cmd,cwd=ROOT/m,env=env,check=True)
def legacy(d):
    for app,request,want in [
        ('chat',dict(op='send',room='weekly',key='u1',body='ready'),dict(seq=1)),
        ('chat',dict(op='send',room='weekly',key='u1',body='ready'),dict(seq=1)),
        ('relay',dict(op='queue',room='weekly',key='u2',body='hello'),{}),
        ('relay',dict(op='deliver',room='weekly',key='u2'),dict(seq=2)),
        ('chat',dict(op='recall',room='weekly',seq=2),{}),
        ('views',dict(op='inbox'),dict(rooms=[dict(room='weekly',last=2,body='',visible=1)])),
        ('views',dict(op='list',room='weekly',before=2,limit=10),dict(items=[dict(seq=1,body='ready',recalled=False)])),
        ('ops',dict(op='status'),dict(zone='east',epoch=0))]:
        raw=subprocess.check_output([ROOT/'bin'/app,d],input=json.dumps(dict(request,team='acme'))+'\n',text=True)
        r=json.loads(raw)
        if not all(r.get(k)==v for k,v in dict(want,code='ok').items()):raise RuntimeError((app,r,want))
    print('Existing client checks passed.')
if __name__=='__main__':
    import tempfile
    if sys.argv[1]=='demo':
        d=Path(sys.argv[2]);boot(d,['acme','harbor'])
        db=sqlite3.connect(d/'east.db')
        db.executemany("insert into messages values('acme','weekly',?,?,?,?,?)",[(n,str(n),'message '+str(n),int(n%11==0),n) for n in range(1,91)])
        db.commit();db.close()
    else:
        build(ROOT/'bin')
        if sys.argv[1]=='test':
            build(ROOT/'bin','test')
            with tempfile.TemporaryDirectory() as base:
                d=Path(base)/'local';boot(d,['acme']);legacy(d)
