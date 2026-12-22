"""Run only our own controlled implementations. Real local SQLite files, independent Go processes."""
from assemble import *
import sqlite3,select,time,random,threading,contextlib,collections
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0,str(HERE/'public'))
import dev
class Wrong(Exception):pass
def check(have,want,label):
    if have!=want:raise Wrong(f'{label}: expected {want!r}, received {have!r}'[:310])
def sql(d,db,stmt,args=(),script=False):
    with contextlib.closing(sqlite3.connect(d/(db+'.db'),timeout=12)) as c:
        with c:
            if script:return c.executescript(stmt)
            return c.execute(stmt,args).fetchall()
def trace(d,zone):
    tbl='messages' if zone=='east' else 'archive'
    t,r,s=('team','room','seq') if zone=='east' else ('owner','thread','position')
    sql(d,zone,'CREATE TABLE flow(team TEXT,room TEXT,seq INTEGER)')
    for action in ('insert','update','delete'):
        side='NEW' if action!='delete' else 'OLD'
        sql(d,zone,f"""CREATE TRIGGER monitor_{action} AFTER {action} ON {tbl}
               BEGIN INSERT INTO flow VALUES({side}.{t},{side}.{r},{side}.{s});END""")
def records(d,z,t):
    statement=("select room,seq,request,body,recalled,revision from messages where team=?" if z=='east'
        else "select thread,position,client_ref,payload, d.position is not null, change_no from archive left join retractions d using(owner,thread,position) where owner=?")
    return {(r,i):(key,b,h,v) for r,i,key,b,h,v in sql(d,z,statement,(t,))}
def setup(d,size,nt):
    dev.boot(d,['alpha','beta'])
    for t,n in [('alpha',size),('beta',37)]:
        rows=[]
        for j in range(n):
            room=f'room-{j%nt:02}'
            seq=j//nt+1
            rows.append((t,room,seq,'ticket-'+str(seq),f'{t} note 你好 {j}',int(j%19==14),j+1))
        with contextlib.closing(sqlite3.connect(d/'east.db')) as c:
            with c:c.executemany('insert into messages values(?,?,?,?,?,?,?)',rows)
    sql(d,'west',"insert into archive values('beta','room-00',1,'ticket-1','unrelated backup',1)")
    for z in ('east','west'):trace(d,z)
class Client:
    def __init__(self,d,build,role):
        self.d,self.exe,self.role=d,LAB/'bin'/build/role,role;self.p=None;self.calls=0;self.reopens=-1;self.start()
    def close(self):
        if self.p:
            if self.p.poll()==None:self.p.kill()
            self.p.wait(timeout=4);self.p.stdin.close();self.p.stdout.close();self.log.close();self.p=None
    def start(self):
        self.close();self.reopens+=1
        self.log=(self.d/(self.role+'.log')).open('ab')
        self.p=subprocess.Popen([self.exe,self.d],cwd=self.d,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=self.log,env={'GOMAXPROCS':'2','LANG':'C'})
    def __call__(self,op,team='alpha',expect='ok',drop=False,**kw):
        q=dict(op=op,team=team,**kw)
        self.p.stdin.write(json.dumps(q).encode()+b'\n');self.p.stdin.flush();self.calls+=1
        if not select.select([self.p.stdout],[],[],14)[0]:raise TimeoutError((self.role,op))
        if drop:
            self.start();return
        line=self.p.stdout.readline()
        if not line:raise RuntimeError('missing response '+self.role)
        a=json.loads(line)
        if isinstance(expect,tuple):check(a.get('code') in expect,True,self.role+'.'+op)
        else:check(a.get('code'),expect,self.role+'.'+op)
        return a
def concurrent(*actions):
    gate=threading.Barrier(len(actions))
    def run(a):
        gate.wait(timeout=15)
        return a()
    with ThreadPoolExecutor(max_workers=len(actions)) as pool:
        return list(pool.map(run,actions))
def tally(d,z):
    return sql(d,z,"select coalesce(max(rowid),0) from flow")[0][0]
def touched(d,z,after):
    return sql(d,z,"select count(*) from (select distinct team,room,seq from flow where rowid>?)",(after,))[0][0]
def mirror(d,z,ledger):
    raw=records(d,z,'alpha')
    check(len(raw),len(ledger),z+' message count')
    for k,v in ledger.items():
        check(raw.get(k,())[:3],v[:3],z+' stored '+str(k))
    versions=[v[3] for v in raw.values()]
    check(len(set(versions)),len(raw),'revision collisions')
    return raw
def exercise(mapping,size,nt=7,strict=True,parallel=False):
    # Isolate version gaps using the same ordered calls. Race real processes separately in full runs.
    dispatch=concurrent if parallel else lambda *fs:[f() for f in fs]
    events=[];measurements={}
    result={'parallel':parallel,'programs':mapping,'initial':size,'rooms':nt,'events':events,'observed':measurements}
    with tempfile.TemporaryDirectory(dir=LAB,prefix='case-') as tmp,contextlib.ExitStack() as stack:
        d=Path(tmp)/'db';setup(d,size,nt)
        clients=[]
        def client(role):
            v=Client(d,mapping[role],role);clients.append(v);stack.callback(v.close);return v
        chat,relay,views,ops=[client(k) for k in ROLES]
        alt,second,other=client('chat'),client('ops'),client('views')
        current=records(d,'east','alpha')
        protected={z:records(d,z,'beta') for z in ('east','west')}
        room='room-00';job='case-'+str(size)
        def say(c,key,r=room):
            return c('send',room=r,key=key,body='hello '+key)['seq']
        def note(r,k,no):
            expected=1+max((n for x,n in current if x==r),default=0)
            check(no,expected,'sequence '+k)
            current[r,no]=(k,'hello '+k,0,None)
        def retract(r,no):
            x=current[r,no];current[r,no]=(x[0],x[1],1,None)
        def page(r,cut=0,limit=8):
            rows=[(n,v) for (x,n),v in current.items() if x==r and (not cut or n<cut)]
            return [dict(seq=n,body='' if v[2] else v[1],recalled=bool(v[2])) for n,v in sorted(rows,reverse=True)[:limit]]
        def read(r,cut=0,c=views):
            got=c('list',room=r,before=cut,limit=8)['items']
            check(got,page(r,cut),'history '+r)
            return got
        def inbox():
            rooms=[]
            for r in sorted({a for a,n in current}):
                msg=page(r,limit=1)[0]
                count=sum(1 for (s,i),v in current.items() if s==r and not v[2])
                rooms.append(dict(room=r,last=msg['seq'],body=msg['body'],visible=count))
            check(views('inbox')['rooms'],rooms,'conversation summary')
        def status(z,n):
            a=ops('status');check((a['zone'],a['epoch']),(z,n),'route')
            actual=sql(d,'catalog',"SELECT zone,epoch FROM tenants WHERE team='alpha'")[0]
            check(actual,(z,n),'persisted route')
        def move(to,key,expected='ok'):ops('move',to=to,job=key,expect=expected)
        def budget(after,z):
            count=touched(d,z,after)
            check(count<=64,True,'maintenance slice budget')
            measurements['maxKeysInSlice']=max(measurements.get('maxKeysInSlice',0),count)
        def converge(z,n):
            turns=0;bound=(len(current)+64+31)//32+12
            while ops('status')['zone']!=z:
                if turns>=bound:raise Wrong('no convergence after maintenance budget')
                before=tally(d,z)
                ops('tick')
                budget(before,z)
                turns+=1
                if turns==2 and strict:ops.start()
            status(z,n)
            measurements[z+'CatchupTicks']=turns
        def guard():
            for z in ('east','west'):check(records(d,z,'beta'),protected[z],'other tenant '+z)
            check(other('list',team='beta',room=room,before=0,limit=1)['items'][0]['body'].startswith('beta'),True,'tenant boundary')
        try:
            status('east',0)
            cut=read(room)[-1]['seq'];inbox()
            relay('queue',room=room,key='later',body='hello later')
            oldkey='ticket-1'
            check(chat('send',room=room,key=oldkey,body=current[room,1][1])['seq'],1,'legacy receipt')
            events.append('旧客户端及排队消息')
            move('west',job);move('west',job)
            move('east',job,'conflict');move('west','competing','conflict')
            mark=tally(d,'west');ops('tick');budget(mark,'west')
            status('east',0)
            events.append('重复申请与竞争申请')
            if strict:
                # SQLite rejects a storage write inside a batch. A failed copy cannot become authoritative.
                before_block=tally(d,'west')
                sql(d,'west',f'''CREATE TRIGGER unavailable BEFORE INSERT ON archive WHEN NEW.owner='alpha' AND (SELECT count(*) FROM flow)>{before_block+1}
                   BEGIN SELECT RAISE(ABORT,'maintenance pause');END''')
                ops('tick',expect=('retry','ok'))
                status('east',0)
                note(room,'delay',say(chat,'delay'))
                read(room)
                sql(d,'west','DROP TRIGGER unavailable')
                events.append('目标写入中断，原区仍能收发')
            # Service is killed before the controller consumes a completed maintenance response.
            mark=tally(d,'west');ops('tick',drop=True);budget(mark,'west')
            move('west',job)
            first=records(d,'west','alpha')
            measurements['beforeInterruption']=len(first)
            if strict:
                check(0<len(first)<size,True,'intermediate snapshot')
            candidate=next((k for k in sorted(first) if not current[k][2]),(room,1))
            chat('recall',room=candidate[0],seq=candidate[1]);retract(*candidate)
            chat('recall',room=candidate[0],seq=candidate[1])
            read(candidate[0])
            events.append('搬过的消息又被撤回，调度重启')
            # Dirty writes from three processes and overlapping controllers use real SQLite transactions.
            relay('queue',room=room,key='contended',body='hello contended')
            mark=tally(d,'west')
            same=dispatch(lambda:say(chat,'contended'),lambda:say(alt,'contended'),lambda:relay('deliver',room=room,key='contended')['seq'],lambda:ops('tick'),lambda:second('tick'))
            check(len(set(same[:3])),1,'live / deferred duplicate')
            check(touched(d,'west',mark)<=128,True,'concurrent slices')
            note(room,'contended',same[0]);guard()
            x,y,_=dispatch(lambda:say(chat,'fast'),lambda:say(alt,'other','room-01'),lambda:ops('tick'))
            note(room,'fast',x);note('room-01','other',y)
            mirror(d,'east',current);inbox();read(room,cut)
            events.append('三路同时投同一请求与两路维护' if parallel else '三路依次投相同请求及两路维护')
            converge('west',1)
            check(mirror(d,'west',current),records(d,'east','alpha'),'message fidelity at cutover')
            events.append('异构存储切换与双库逐条核账')
            # Temporarily remove only the synthetic previous file. Old handles cannot hide a data dependency.
            (d/'east.db').rename(d/'offline-east')
            read(room,cut);inbox()
            check(chat('send',room=room,key=oldkey,body=current[room,1][1])['seq'],1,'receipt after move')
            chat('send',room=room,key=oldkey,body='changed',expect='conflict')
            note(room,'after',say(chat,'after'))
            seq=relay('deliver',room=room,key='later')['seq']
            note(room,'later',seq)
            relay.start()
            check(relay('deliver',room=room,key='later')['seq'],seq,'deferred replay')
            chat('recall',room=room,seq=seq);retract(room,seq)
            chat('recall',room='room-01',seq=2);retract('room-01',2)
            read(room);inbox();mirror(d,'west',current)
            events.append('原区离线、旧游标、延迟投递与撤回')
            (d/'offline-east').rename(d/'east.db')
            guard()
            relay('queue',room=room,key='backLater',body='hello backLater')
            move('east','undo');ops('tick')
            sent=say(alt,'return');note(room,'return',sent);read(room)
            chat('recall',room=room,seq=3);retract(room,3)
            converge('east',2)
            check(mirror(d,'east',current),records(d,'west','alpha'),'message fidelity on rollback')
            move('west',job);ops('tick');status('east',2);guard()
            (d/'west.db').rename(d/'offline-west')
            note(room,'backLater',relay('deliver',room=room,key='backLater')['seq'])
            for c in [chat,relay,views,ops]:c.start()
            check(say(chat,'return'),sent,'receipt after rollback')
            status('east',2);inbox();read(room,cut);read('room-01');mirror(d,'east',current)
            measurements['finalMessages']=len(current)
            events.append('带增量回切、迟到旧指令和第二次离线')
            result['pass']=True
        except (Wrong,KeyError,IndexError) as e:
            result.update({'pass':False,'failure':str(e)[:390]})
        result['commands']=sum(c.calls for c in clients)
        result['reopens']=sum(c.reopens for c in clients)
    return result
def suite():
    for name in ('ref','snapshot'):
        r=exercise(dict.fromkeys(ROLES,name),517)
        print(name,r,flush=True)
if __name__=='__main__' and 'smoke' in sys.argv:suite()

def alter(key,rel,needle=None,change=None):
    role=rel.split('/')[0];src=WORK/'ref'
    key=Path(tempfile.mkdtemp(prefix=key+'-',dir=WORK)).name
    d=WORK/key
    (d/'third_party').symlink_to(WORK/'third_party',target_is_directory=True)
    shutil.copytree(src/role,d/role)
    p=d/rel
    if needle is not None:
        put(p,sub(p.read_text(),needle,change))
    elif (WORK/'old'/rel).exists():put(p,(WORK/'old'/rel).read_bytes())
    else:p.unlink()
    try:build(key,role)
    except subprocess.CalledProcessError:
        return dict(kind='not-built',file=rel)
    r=exercise({k:key if k==role else 'ref' for k in ROLES},517)
    return dict(kind='behavior',file=rel,case=r)
def full():
    import itertools
    variants=json.loads((OUT/'inputs.json').read_text())['versions']
    grid={''.join(bits):{r:('ref' if b=='1' else 'old') for r,b in zip(ROLES,bits)} for bits in itertools.product('01',repeat=4)}
    reasons={
     'skip-recalls':('ops/internal/conversion/convert.go','if m.Recalled {','if false && m.Recalled {'),
     'early-cutover':('ops/internal/admin/job.go','len(batch) < 64 && phase','len(batch) <= 64 && phase'),
     'forget-cursor':('ops/internal/admin/job.go','seen = row.Rev','seen = 0'),
     'oversized-copy':('ops/internal/conversion/convert.go','ORDER BY revision LIMIT 64','ORDER BY revision LIMIT 128'),
     'wrong-rollback':('ops/internal/conversion/convert.go','m.Body, m.Recalled, m.Rev','m.Body, false, m.Rev'),
     'leak-in-preview':('views/internal/digest/digest.go','CASE WHEN m.recalled THEN','CASE WHEN 0 THEN')
    }
    with ThreadPoolExecutor(max_workers=4) as ex:
        checks={(v,n):ex.submit(exercise,dict.fromkeys(ROLES,v),n,nt,True,True) for v in ['ref','snapshot'] for n,nt in [(517,7),(2049,13),(8193,23)]}
        cases={k:ex.submit(exercise,v,517) for k,v in grid.items()}
        controls={k:ex.submit(alter,k,*v) for k,v in reasons.items()}
        fileset={rel:ex.submit(alter,'minus'+str(i),rel) for i,rel in enumerate(variants['ref']['changed'])}
        data=dict(roles=ROLES,solutions={v+'-'+str(n):r.result() for (v,n),r in checks.items()},matrix={k:v.result() for k,v in cases.items()},faults={k:v.result() for k,v in controls.items()},fileDrop={k:v.result() for k,v in fileset.items()})
    save(OUT/'evidence.json',data)
    print('solutions',[(k,r['pass'],r.get('failure')) for k,r in data['solutions'].items()],flush=True)
    print('matrix',[k for k,r in data['matrix'].items() if r['pass']],flush=True)
    print('mutations',[(k,r['kind'],r.get('case',{}).get('pass')) for k,r in data['faults'].items()])
    print('individual',[(k,r['kind'],r.get('case',{}).get('pass')) for k,r in data['fileDrop'].items()])
    assert all(r['pass'] for r in data['solutions'].values())
    assert [k for k,r in data['matrix'].items() if r['pass']]==['1111']
    for i,role in enumerate(ROLES):
        key='1'*i+'0'+'1'*(3-i)
        assert data['matrix'][key]['failure'].startswith(role+'.'),(role,data['matrix'][key])
    assert all(r['kind']=='behavior' and not r['case']['pass'] for r in data['faults'].values())
if __name__=='__main__' and 'all' in sys.argv:full()

