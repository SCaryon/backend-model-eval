"""Trusted observer. Run external submissions only in the isolated backend."""
import sys,os,json,tempfile,subprocess,sqlite3,select,time,threading,contextlib,importlib.util
from concurrent.futures import ThreadPoolExecutor, wait
from pathlib import Path
ROLES=['chat','relay','views','ops']
LAB=Path(os.environ['LAB'])
devfile=Path(os.environ.get('SCHEMA_DIR',str(Path(__file__).resolve().parents[1]/'im-live/public')))/'dev.py'
spec=importlib.util.spec_from_file_location('schema',devfile)
dev=importlib.util.module_from_spec(spec)
spec.loader.exec_module(dev)
if "response_line" not in globals():
    sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"bench"))
    from wire import response_line, response_json, same_json

class Wrong(Exception):pass
def check(have,want,label):
    if not same_json(have,want):raise Wrong(f'{label}: expected {want!r}, received {have!r}'[:310])
def sql(d,db,stmt,args=(),script=False):
    with contextlib.closing(sqlite3.connect(d/(db+'.db'),timeout=12)) as c:
        with c:
            if script:return c.executescript(stmt)
            return c.execute(stmt,args).fetchall()
def trace(d,zone):
    sql(d,zone,"CREATE TABLE flow(team TEXT,room TEXT,seq INTEGER)")
    fields=("team","room","seq") if zone=="east" else ("owner","thread","position")
    for table in (["messages"] if zone=="east" else ["archive","retractions"]):
        for op in ("insert","update","delete"):
            side="OLD" if op=="delete" else "NEW"
            names=",".join(side+"."+v for v in fields)
            sql(d,zone,f"CREATE TRIGGER monitor_{op}_{table} AFTER {op} ON {table} BEGIN INSERT INTO flow VALUES({names});END")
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
    # A valid older copy with a lagging recall and no knowledge of subsequent messages.
    for n in (1,2):
        sql(d,'west',"insert into archive values('alpha','room-00',?,?,?,?)",(n,'ticket-'+str(n),'alpha note 你好 '+str((n-1)*nt),(n-1)*nt+1))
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

    def __call__(self,op,team='alpha',expect='ok',drop=False,sent=None,**kw):
        q=dict(op=op,team=team,**kw)
        for attempt in range(6):
            self.p.stdin.write(json.dumps(q).encode()+b'\n');self.p.stdin.flush();self.calls+=1
            if sent:sent.set()
            if drop:
                if not select.select([self.p.stdout],[],[],16)[0]:raise Wrong(self.role+'.'+op+' timeout')
                self.start();return
            try:
                a=response_json(response_line(self.p.stdout,16))
            except (TimeoutError,EOFError,AssertionError,UnicodeError) as err:
                raise Wrong(self.role+'.'+op+' incomplete or invalid JSON') from err
            if not isinstance(a,dict):raise Wrong('bad JSON object')
            allowed=expect if isinstance(expect,tuple) else (expect,)
            if a.get('code') in allowed:return a
            if a.get('code')!='retry':break
            time.sleep(.01*(attempt+1))
        raise Wrong(f"{self.role}.{op}: expected {expect}, received {a.get('code')}")
def together(*actions):
    gate=threading.Barrier(len(actions))
    def run(a):
        gate.wait(timeout=16)
        return a()
    with ThreadPoolExecutor(max_workers=len(actions)) as pool:return list(pool.map(run,actions))
def overlap(d,*actions):
    # Queue independent requests behind the same catalog writer before releasing them.
    ready=[threading.Event() for _ in actions]
    with ThreadPoolExecutor(max_workers=len(actions)) as pool,contextlib.closing(sqlite3.connect(d/'catalog.db',timeout=12)) as db:
        db.execute("BEGIN IMMEDIATE")
        try:
            fs=[pool.submit(fn,flag) for fn,flag in zip(actions,ready)]
            if not all(f.wait(12) for f in ready):raise Wrong('requests could not reach cutover barrier')
        finally:db.rollback()
        return [f.result() for f in fs]
def tally(d,z):return sql(d,z,"SELECT coalesce(max(rowid),0) FROM flow")[0][0]
def touched(d,z,after,excluded=()):
    return len({tuple(v) for v in sql(d,z,"SELECT DISTINCT room,seq FROM flow WHERE team='alpha' AND rowid>?",(after,))}-set(excluded))
def detach(d,z,clients):
    for c in clients:c.close()
    # No live host or app handles. Include WAL and transient companions.
    sql(d,z,'PRAGMA wal_checkpoint(TRUNCATE)')
    stash=d.parent/('detached-'+z)
    stash.mkdir()
    for f in d.glob(z+'.db*'):f.rename(stash/f.name)
    for c in clients:c.start()
    return stash
def restore(d,z,clients,stash):
    for c in clients:c.close()
    for f in d.glob(z+'.db*'):
        # Some SQLite clients create an empty placeholder when connecting.
        f.rename(d.parent/('created-'+f.name))
    for f in stash.iterdir():f.rename(d/f.name)
    for c in clients:c.start()
def no_shadow(d):
    for f in d.rglob('*'):
        if f.is_symlink() or f.name.endswith(('-wal','-shm','-journal','.log')):continue
        if not f.is_file():continue
        if f.suffix=='.db':
            with contextlib.closing(sqlite3.connect(f,timeout=12)) as db:
                tables=[r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")]
                for table in tables:
                    if (f==d/'east.db' and table=='messages') or (f==d/'west.db' and table in ('archive','retractions')):continue
                    name=table.replace('"','""')
                    for row in db.execute('select * from "'+name+'"'):
                        if any('alpha note' in str(v) for v in row):raise Wrong('historical body in auxiliary store')
        elif b'alpha note' in f.read_bytes():raise Wrong('extra message store')

def mirror(d,z,ledger):
    raw=records(d,z,'alpha')
    check(len(raw),len(ledger),z+' message count')
    for k,v in ledger.items():
        check(raw.get(k,())[:3],v[:3],z+' stored '+str(k))
    versions=[v[3] for v in raw.values()]
    check(len(set(versions)),len(raw),'revision collisions')
    return raw
@contextlib.contextmanager
def live_lab(build="",teams=("alpha",),size=0):
    """Fresh service processes, durable store and scheduler for each independent case."""
    with tempfile.TemporaryDirectory(dir=LAB) as tmp,contextlib.ExitStack() as stack:
        d=Path(tmp)/"data"
        dev.boot(d,teams)
        for zone in ("east","west"):
            trace(d,zone)
        with contextlib.closing(sqlite3.connect(d/"east.db")) as db, db:
            for team in teams:
                db.executemany("INSERT INTO messages VALUES(?,?,?,?,?,?,?)",
                    [(team,"room",n,str(n),team+str(n),0,n*3) for n in range(1,size+1)])
        clients=[]
        for role in (*ROLES,"ops"):
            c=Client(d,build,role)
            stack.callback(c.close)
            clients.append(c)
        yield (d,*clients)


def finish_move(ops,team,zone,epoch,remaining):
    for n in range(remaining+1):
        state=ops("status",team=team)
        if state["zone"]==zone:
            check(state["epoch"],epoch,"cutover count")
            return n
        if n<remaining:
            ops("tick",team=team)
    raise Wrong("migration did not finish within its maintenance budget")


def tenant_jobs(build=""):
    teams=("alpha","beta")
    with live_lab(build,teams,129) as (d,chat,relay,views,ops,other):
        for team in teams:
            ops("move",team=team,job="ticket-52",to="west")
        together(lambda:ops("tick",team=teams[0]),lambda:other("tick",team=teams[1]))
        # Duplicate receipts and late writes must survive both moves independently.
        for team in teams:
            ops("move",team=team,job="ticket-52",to="west")
            chat("recall",team=team,room="room",seq=1)
            chat("send",team=team,room="room",key="late",body=team)
        for team in reversed(teams):
            finish_move(ops,team,"west",1,16)
            check(records(d,"west",team),records(d,"east",team),"tenant replica")
            ops("move",team=team,job="ticket-52",to="west")
            ops("move",team=team,job="ticket-52",to="east",expect="conflict")
            inbox=views("inbox",team=team)["rooms"]
            check([(r["room"],r["last"],r["visible"],r["body"]) for r in inbox],
                  [("room",130,129,team)],"tenant digest")
        return {"teams":len(teams)}


def target_busy(build=""):
    # Hold an actual writer reservation, unlike the immediate rejection trigger.
    # Check completion while the lock is still held, not a latency measured afterwards.
    with live_lab(build,size=129) as (d,chat,relay,views,ops,other):
        ops("move",job="busy",to="west")
        def send(key):
            return chat("send",room="online",key=key,body=key)["seq"]
        def read():
            return views("list",room="room",before=2,limit=1)["items"]
        def status():
            state=other("status")
            return state["zone"],state["epoch"]
        check(send("warm"),1,"warmup")
        anchor=read()
        check([(r["seq"],r["body"]) for r in anchor],[(1,"alpha1")],"anchor")
        check(status(),("east",0),"initial route")
        with ThreadPoolExecutor(max_workers=4) as pool,contextlib.closing(sqlite3.connect(d/"west.db")) as lock:
            lock.execute("BEGIN IMMEDIATE")
            try:
                sent=threading.Event()
                tick=pool.submit(ops,"tick",sent=sent,expect=("ok","retry"))
                if not sent.wait(4):
                    raise Wrong("maintenance request not dispatched")
                wait([tick],timeout=0.12)
                jobs={"send":pool.submit(send,"live"),"list":pool.submit(read),
                      "status":pool.submit(status)}
                _,blocked=wait(jobs.values(),timeout=1.5)
                if blocked:
                    raise Wrong("online operations stalled behind target writer: "+
                                ", ".join(k for k,f in jobs.items() if f in blocked))
                check(jobs["send"].result(),2,"online sequence")
                check(jobs["list"].result(),anchor,"read while target busy")
                check(jobs["status"].result(),("east",0),"route while target busy")
            finally:
                lock.rollback()
            tick.result()
        finish_move(ops,"alpha","west",1,16)
        check(send("live"),2,"online receipt after cutover")
        check(records(d,"west","alpha"),records(d,"east","alpha"),"online writes")
        return {"onlineBeforeUnlock":list(jobs)}


def interrupted_tick(build=""):
    with live_lab(build,size=257) as (d,chat,relay,views,ops,other):
        ops("move",job="restore",to="west")
        for _ in range(2):
            ops("tick")
        saved=records(d,"west","alpha")
        # Interrupt a dispatched request without waiting for readable stdout.
        # A writer reservation keeps the route from advancing during the cut.
        with contextlib.closing(sqlite3.connect(d/"catalog.db")) as lock:
            lock.execute("BEGIN IMMEDIATE")
            try:
                ops.p.stdin.write(b'{"op":"tick","team":"alpha"}\n')
                ops.p.stdin.flush()
                time.sleep(.025)
                pending=not select.select([ops.p.stdout],[],[],0)[0]
                ops.close()
            finally:
                lock.rollback()
        ops.start()
        after=records(d,"west","alpha")
        check(all(after.get(k)==v for k,v in saved.items()),True,"lost committed copy progress")
        ops("move",job="restore",to="west")
        chat("recall",room="room",seq=1)
        check(chat("send",room="room",key="after",body="after")["seq"],258,"restart sequence")
        finish_move(ops,"alpha","west",1,18)
        check(records(d,"west","alpha"),records(d,"east","alpha"),"resumed replica")
        row,=views("list",room="room",before=2,limit=1)["items"]
        check((row["seq"],row["body"],row["recalled"]),(1,"",True),"revived recall")
        return {"previouslyCopied":len(saved),"pendingAtStop":pending}


def continuity(build=""):
    result={}
    for name,probe in (("tenant",tenant_jobs),("busy",target_busy),("restart",interrupted_tick)):
        try:
            result[name]={"pass":True,"observed":probe(build)}
        except (Wrong,KeyError,IndexError,ValueError,TypeError,BrokenPipeError) as e:
            result[name]={"pass":False,"failure":str(e)[:390]}
    return result


def exercise(mapping,size,nt=7,strict=True,parallel=False):
    # Isolate version gaps using the same ordered calls. Race real processes separately in full runs.
    dispatch=together if parallel else lambda *fs:[f() for f in fs]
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
        previous_high=max(r[3] for r in current.values())
        protected={z:records(d,z,'beta') for z in ('east','west')}
        room='room-00';job='case-'+str(size)
        def say(c,key,r=room):
            return c('send',room=r,key=key,body='hello '+key)['seq']
        def note(r,k,no):
            expected=1+max((n for x,n in current if x==r),default=0)
            check(no,expected,'sequence '+k)
            current[r,no]=(k,'hello '+k,0,None)
        def retract(r,no):
            x=current[r,no]
            if not x[2]:current[r,no]=(x[0],x[1],1,None)
        def page(r,cut=0,limit=8,ledger=current):
            rows=[(n,v) for (x,n),v in ledger.items() if x==r and (not cut or n<cut)]
            return [dict(seq=n,body='' if v[2] else v[1],recalled=bool(v[2])) for n,v in sorted(rows,reverse=True)[:limit]]
        def fields(rows,keys):
            if not isinstance(rows,list):raise Wrong('expected a list')
            return [{k:a[k] for k in keys} for a in rows]
        def history(rows):return fields(rows,('seq','body','recalled'))
        def read(r,cut=0,c=views,limit=8,team='alpha'):
            ledger=current if team=='alpha' else protected['east']
            got=c('list',team=team,room=r,before=cut,limit=limit)['items']
            check(history(got),page(r,cut,limit,ledger),f'history {team}/{r} before={cut} limit={limit}')
            return got
        def scan(team='alpha',client=views):
            # The oldest position also exists in the other company's archive.
            # Compare every page (including the empty tail) against the ledger.
            read(room,2,client,team=team)
            before=0
            while True:
                rows=read(room,before,client,limit=100,team=team)
                if not rows:break
                before=rows[-1]['seq']
        def inbox():
            rooms=[]
            for r in sorted({a for a,n in current}):
                msg=page(r,limit=1)[0]
                count=sum(1 for (s,i),v in current.items() if s==r and not v[2])
                rooms.append(dict(room=r,last=msg['seq'],body=msg['body'],visible=count))
            check(fields(views('inbox')['rooms'],('room','last','body','visible')),rooms,'conversation summary')
        def status(z,n):
            a=ops('status');check((a['zone'],a['epoch']),(z,n),'route')
            actual=sql(d,'catalog',"SELECT zone,epoch FROM tenants WHERE team='alpha'")[0]
            check(actual,(z,n),'persisted route')
        def move(to,key,expected='ok'):ops('move',to=to,job=key,expect=expected)
        def budget(after,z):
            count=touched(d,z,after)
            check(count<=64,True,'maintenance slice budget')
            measurements['maxKeysInSlice']=max(measurements.get('maxKeysInSlice',0),count)

        def guard():
            for z in ('east','west'):check(records(d,z,'beta'),protected[z],'other tenant '+z)
            read(room,c=other,limit=1,team='beta')
            scan('beta',other)
            no_shadow(d)
        def converge(z,n,key):
            # Exercise both directions. At EVERY maintenance opportunity, including the
            # last, overlap the live path with promotion. This catches stale writers.
            turns=0
            bound=(len(current)+31)//32+12
            while ops('status')['zone']!=z:
                if turns>=bound:raise Wrong('no convergence after maintenance budget')
                before=tally(d,z)
                if parallel and strict:
                    name=f'cut-{z}-{turns}'
                    if turns%2==0:
                        relay('queue',room='jobs',key=name,body='hello '+name)
                        post=lambda flag:relay('deliver',room='jobs',key=name,sent=flag)
                    else:post=lambda flag:chat('send',room='jobs',key=name,body='hello '+name,sent=flag)
                    # A stable, independent anchor is readable throughout the switch.
                    anchor=page(room,cut)
                    pos=(1 if z=='west' else 9)+turns%8
                    send,_,lst,_=overlap(d,post,lambda flag:ops('tick',sent=flag),
                        lambda flag:other('list',room=room,before=cut,limit=8,sent=flag),
                        lambda flag:alt('recall',room='room-02',seq=pos,sent=flag))
                    note('jobs',name,send['seq']);retract('room-02',pos)
                    check(history(lst['items']),anchor,'page during cutover')
                    count=touched(d,z,before,[('jobs',send['seq']),('room-02',pos)])
                    check(count<=64,True,'maintenance budget during promotion')
                    measurements['overlappedTicks']=measurements.get('overlappedTicks',0)+1
                else:
                    ops('tick')
                    budget(before,z)
                turns+=1
                if turns==2 and strict:ops.start()
            status(z,n)
            # A lost success response can be retried while the destination
            # is still current. It must not start a second migration.
            move(z,key)
            status(z,n)
            scan()
            scan('beta',other)
            measurements[z+'CatchupTicks']=turns
        def visible(z):
            nonlocal previous_high
            # A legitimate write committed after promotion need not be on the previous volume.
            v=mirror(d,z,current)
            for key,(_,_,_,version) in current.items():
                if version is not None:check(v[key][3],version,'original revision')
                else:check(v[key][3]>previous_high,True,'new revision must advance')
            previous_high=max(row[3] for row in v.values())
            current.update(v)
            read(room,cut);inbox()
            if any(r=='jobs' for r,i in current):read('jobs')
        try:
            status('east',0)
            cut=read(room)[-1]['seq'];inbox()
            relay('queue',room=room,key='later',body='hello later')
            oldkey='ticket-1'
            check(chat('send',room=room,key=oldkey,body=current[room,1][1])['seq'],1,'legacy receipt')
            events.append('原有收发与排队')
            if mapping['ops']!='old':
                ops('status',team='absent',expect='missing')
                ops('move',team='absent',to='west',job='x',expect='missing')
                move('north','invalid','conflict')
                move('east','already','conflict')
            move('west',job);move('west',job)
            move('east',job,'conflict');move('west','competing','conflict')
            mark=tally(d,'west');ops('tick');budget(mark,'west');status('east',0)
            events.append('幂等与冲突')
            if strict:
                for op in ('INSERT','UPDATE'):
                    sql(d,'west',f"""CREATE TRIGGER unavailable_{op} BEFORE {op} ON archive WHEN NEW.owner='alpha'
                       BEGIN SELECT RAISE(ABORT,'maintenance pause');END""")
                ops('tick',expect=('retry','ok'));status('east',0)
                note(room,'delay',say(chat,'delay'));read(room)
                for op in ('INSERT','UPDATE'):sql(d,'west','DROP TRIGGER unavailable_'+op)
                events.append('目标区拒绝写入，原区持续收发')
            mark=tally(d,'west');ops('tick',drop=True);budget(mark,'west')
            move('west',job)
            first=records(d,'west','alpha')
            measurements['beforeInterruption']=len(first)
            # Explicitly exercise old idempotency even when the copy order varies.
            for _ in range(2):chat('recall',room=room,seq=1)
            retract(room,1);read(room)
            events.append('丢回执重开，撤回已存在的历史副本')
            relay('queue',room=room,key='contended',body='hello contended')
            mark=tally(d,'west')
            same=dispatch(lambda:say(chat,'contended'),lambda:say(alt,'contended'),lambda:relay('deliver',room=room,key='contended')['seq'],lambda:ops('tick'),lambda:second('tick'))
            check(len(set(same[:3])),1,'live / deferred duplicate')
            check(touched(d,'west',mark,[(room,same[0])])<=128,True,'two maintenance slices without online insert')
            note(room,'contended',same[0]);guard()
            base=tally(d,'west')
            x,y,_=dispatch(lambda:say(chat,'fast'),lambda:say(alt,'other','room-01'),lambda:ops('tick'))
            note(room,'fast',x);note('room-01','other',y)
            check(touched(d,'west',base,[(room,x),('room-01',y)])<=64,True,'single slice without online inserts')
            visible('east')
            events.append('三路投同一请求及两路维护')
            converge('west',1,job)
            # Keep all workers alive across the promotion and use their original connections.
            if strict:visible('west')
            move('east',job,'conflict');move('west','redundant','conflict')
            events.append('不停进程切到归档区')
            stash=detach(d,'east',clients)
            # beta still lives in east, so only query alpha while it is offline.
            scan()
            read(room,cut);inbox()
            check(chat('send',room=room,key=oldkey,body=current[room,1][1])['seq'],1,'revoked receipt after move')
            chat('send',room=room,key=oldkey,body='changed',expect='conflict')
            note(room,'after',say(chat,'after'))
            seq=relay('deliver',room=room,key='later')['seq']
            note(room,'later',seq)
            relay.start()
            check(relay('deliver',room=room,key='later')['seq'],seq,'deferred replay')
            relay('queue',room=room,key='later',body='other',expect='conflict')
            relay('deliver',room=room,key='unknown',expect='missing')
            chat('recall',room=room,seq=seq+100,expect='missing')
            check(views('list',room='blank',before=0,limit=1)['items'],[],'empty conversation')
            for limit in (-1,0,101):views('list',room=room,before=0,limit=limit,expect='conflict')
            chat('recall',room=room,seq=seq);retract(room,seq)
            chat('recall',room='room-01',seq=2);retract('room-01',2)
            read(room);inbox();visible('west')
            events.append('彻底断开原区后冷启动和迟到的定时投递')
            # The small case can return in a single delta. Larger cases need multiple slices.
            if size>1024:
                for i in range(73):
                    key='late-'+str(i);note('returns',key,say(chat,key,'returns'))
                visible('west')
            restore(d,'east',clients,stash)
            guard()
            relay('queue',room=room,key='backLater',body='hello backLater')
            move('east','undo')
            # Even the first return tick must exercise the online workload.
            converge('east',2,'undo')
            visible('east')
            sent=say(alt,'return');note(room,'return',sent);read(room)
            check(current[room,4][2],0,'first recall fixture')
            chat('recall',room=room,seq=4);retract(room,4)
            visible('east')
            move('west',job);ops('tick');status('east',2);guard()
            detach(d,'west',clients)
            scan()
            scan('beta',other)
            note(room,'backLater',relay('deliver',room=room,key='backLater')['seq'])
            for c in clients:c.start()
            check(say(chat,'return'),sent,'receipt after rollback')
            status('east',2);inbox();read(room,cut);read('room-01');visible('east');no_shadow(d)
            measurements['finalMessages']=len(current)
            events.append('带增量回切并彻底断开归档区')
            result['pass']=True
        except (Wrong,KeyError,IndexError,ValueError,TypeError,BrokenPipeError) as e:
            result.update({'pass':False,'failure':str(e)[:390]})
        result['commands']=sum(c.calls for c in clients)
        result['reopens']=sum(c.reopens for c in clients)
    return result
if __name__=='__main__':
    for key in ('ref','snapshot'):
        r=exercise(dict.fromkeys(ROLES,key),517,7,True,True)
        print(key,r,flush=True)

