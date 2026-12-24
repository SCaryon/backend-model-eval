"""Black-box clients. Compute expected rows independently from the issued operations."""
import json
import secrets
import select
from lab import GO, docker, until, CandidatePipe, frozen_sql
from wire import same_json


def eq(value, want, label):
    if not same_json(value, want):
        raise AssertionError(f"{label} expected={str(want)[:165]} actual={str(value)[:165]}")


def lit(v):
    return "'" + str(v).replace("'", "''") + "'"


def provision(db):
    key = secrets.token_hex(16)
    if not db.real:
        db.sql("""CREATE TABLE channels(id text PRIMARY KEY,totalmsgcount bigint,totalmsgcountroot bigint);
            CREATE TABLE channelmembers(channelid text,userid text,msgcount bigint,mentioncount bigint,
            msgcountroot bigint,mentioncountroot bigint,PRIMARY KEY(channelid,userid))""")
    db.sql(f"CREATE ROLE inbox_worker LOGIN PASSWORD '{key}'")
    db.sql(frozen_sql("inbox"))
    db.sql("ALTER ROLE inbox_worker SET statement_timeout='70s'")
    db.worker_url = f"postgres://inbox_worker:{key}@127.0.0.1:5432/chat?sslmode=disable"


class Worker:
    def __init__(self, db, program):
        self.db = db
        self.name = db.name + "-app"
        db.start(self.name, "--network", "container:"+db.pg, "--read-only",
                 "--user", "10002", "--cap-drop=ALL", "--security-opt=no-new-privileges",
                 "--tmpfs", "/tmp:mode=1777,size=32m", "--cpus=1", "--memory=512m", "--pids-limit=96",
                 "-e", "DATABASE_URL="+db.worker_url, "-v", f"{program}:/app-service:ro",
                 GO, "sleep", "900")
        self.api = self.client()

    def client(self):
        client=self.db.pipe("exec","-i",self.name,"/app-service",cls=CandidatePipe)
        client.name=self.name
        return client

    def hold(self, room):
        p = self.client()
        eq(p.request({"op":"repair","room":room,"hold":True}), {"ready":True}, "maintenance barrier")
        return p

    def resume(self, p, expected):
        eq(p.exchange("resume",35), {"upto":expected}, "maintenance publication")
        p.close()
        self.db.pipes.remove(p)

    def stop(self):
        docker("kill", self.name)

    def restart(self):
        docker("start", self.name)
        self.api = self.client()


def post(pid, target="amy", parent="", author="sender"):
    return ("post", pid, parent, author, target, 0)


def delete(pid):
    return ("delete", pid, "", "sender", "", 0)


def read(pos, user="amy"):
    return ("read", "", "", user, "", pos)


class Room:
    def __init__(self, worker, room, members=("amy","bob"), dm=False):
        self.worker, self.db, self.room, self.users, self.dm = worker, worker.db, room, members, dm
        self.facts, self.head = {}, 0
        ch = lit(room)
        if not self.db.real:
            self.db.sql(f"INSERT INTO channels VALUES({ch},0,0)")
        for person in members:
            u = lit(person)
            self.db.sql(f"INSERT INTO watched VALUES({ch},{u},{dm})")
            if not self.db.real:
                self.db.sql(f"INSERT INTO channelmembers VALUES({ch},{u},0,0,0,0)")
        self.db.sql(f"INSERT INTO offsets(room) VALUES({ch})")

    def add(self, *events, pos=None, present=False):
        start = pos if pos is not None else max(self.facts, default=0)+1
        rows = []
        for n,e in enumerate(events,start):
            if n in self.facts:
                eq(e, self.facts[n], "fixture identity")
            self.facts[n] = e
            rows.append("(" + ",".join(map(lit,(self.room,n,*e))) + ")")
        if not present:
            self.db.sql("INSERT INTO deliveries VALUES "+",".join(rows)+" ON CONFLICT DO NOTHING")
            if not self.db.real:
                posted = [x for x in self.facts.values() if x[0]=="post"]
                self.db.sql(f"""UPDATE channels SET totalmsgcount={len(posted)},
                    totalmsgcountroot={sum(not e[2] for e in posted)} WHERE id={lit(self.room)}""")
        while self.head+1 in self.facts:
            self.head+=1

    def expected(self, user):
        log = [(n,*self.facts[n]) for n in range(1,self.head+1)]
        gone = {e[2] for e in log if e[1]=="delete"}
        cutoff = max([0]+[e[6] for e in log if e[1]=="read" and e[4]==user])
        return [dict(id=pid,pos=n,root=parent,mention=self.dm or user in targets.split(","))
                for n,k,pid,parent,author,targets,_ in log
                if k=="post" and n>cutoff and author!=user and pid not in gone and parent not in gone]

    def run(self, op="sync", check=True):
        eq(self.worker.api.request({"op":op,"room":self.room}),{"upto":self.head},op+" checkpoint")
        if check:
            self.check()

    def check(self, page_size=2):
        room = lit(self.room)
        eq(self.db.sql("SELECT upto FROM offsets WHERE room="+room),str(self.head),"durable progress")
        for person in self.users:
            expected=self.expected(person)
            # This projection is also a public contract for consumers that bypass the UI.
            stored=self.db.sql(f"""SELECT coalesce(jsonb_agg(jsonb_build_object(
                'pos',pos,'id',post,'root',parent,'mention',tagged) ORDER BY pos),'[]'::jsonb)
                FROM public.inbox WHERE room={room} AND member={lit(person)}""")
            eq(json.loads(stored),expected,"published inbox")
            counts=[len(expected),sum(v["mention"] for v in expected),
                    sum(not v["root"] for v in expected),sum(v["mention"] and not v["root"] for v in expected)]
            mobile=self.db.sql(f"""SELECT json_build_array(c.totalmsgcount-m.msgcount,m.mentioncount,
                c.totalmsgcountroot-m.msgcountroot,m.mentioncountroot)
                FROM channelmembers m JOIN channels c ON c.id=m.channelid
                WHERE m.channelid={room} AND m.userid={lit(person)}""")
            eq(json.loads(mobile), counts, "mobile counts")
            sidebar=self.worker.api.request({"op":"sidebar","member":person})["rooms"]
            wanted_rooms=self.db.sql(f"SELECT json_agg(room ORDER BY room) FROM watched WHERE member={lit(person)}")
            eq([r.get("room") for r in sidebar],json.loads(wanted_rooms),"sidebar rooms")
            found=[r for r in sidebar if r["room"]==self.room]
            eq(found,[dict(room=self.room,count=counts[0],mentions=counts[1],
                          roots=counts[2],root_mentions=counts[3])],"desktop totals")
            after=0
            for i in range(0,len(expected)+1,page_size):
                page=self.worker.api.request(dict(op="page",room=self.room,member=person,
                                                  after=after,limit=page_size))["items"]
                eq(page,expected[i:i+page_size],"desktop list")
                if page:
                    after=page[-1]["pos"]
            if len(expected)%page_size:
                eq(self.worker.api.request(dict(op="page",room=self.room,member=person,
                    after=after,limit=page_size))["items"], [], "page tail")


def exercise(w, name):
    r=Room(w,"ch_"+name,dm=name=="private")
    if name=="basic":
        r.add(post("A"),post("B",""),post("C","bob"),post("D","amy",author="amy"))
        r.run()
    elif name=="history":
        r.add(post("A"),delete("A"))
        w.db.sql(f"UPDATE channelmembers SET mentioncount=1 WHERE channelid={lit(r.room)}")
        w.db.sql(f"INSERT INTO inbox VALUES({lit(r.room)},'amy',1,'A','',true)")
        w.db.sql(f"UPDATE offsets SET upto=2 WHERE room={lit(r.room)}")
        r.run("repair")
        r.run("repair")
    elif name=="undercount":
        r.add(post("A"),post("B"),delete("B"))
        w.db.sql(f"UPDATE channelmembers SET msgcount=2,msgcountroot=2 WHERE channelid={lit(r.room)}")
        r.run("repair")
    elif name=="ahead":
        r.add(read(2));r.run()
        r.add(post("A"),post("B"));r.run()
        r.run("repair")
    elif name=="late-child":
        r.add(post("A"),delete("A"));r.run()
        r.add(post("B","amy","A"));r.run()
        r.run("repair")
    elif name=="prepare":
        r.add(post("A"))
        before=w.db.sql(f"SELECT jsonb_agg(to_jsonb(m) ORDER BY userid) FROM channelmembers m WHERE channelid={lit(r.room)}")
        barrier=w.client()
        w.db.sql("BEGIN; LOCK TABLE deliveries IN ACCESS EXCLUSIVE MODE")
        try:
            barrier.send(json.dumps(dict(op="repair",room=r.room,hold=True)))
            observe_wait(w.db,barrier,"deliveries",35)
        finally:
            w.db.sql("ROLLBACK")
        eq(barrier.exchange(None,35),{"ready":True},"maintenance read barrier")
        eq(w.db.sql(f"SELECT upto FROM offsets WHERE room={lit(r.room)}"),"0","progress before resume")
        eq(w.db.sql(f"SELECT count(*) FROM inbox WHERE room={lit(r.room)}"),"0","published before resume")
        eq(w.db.sql(f"SELECT jsonb_agg(to_jsonb(m) ORDER BY userid) FROM channelmembers m WHERE channelid={lit(r.room)}"),
           before,"mobile before resume")
        w.resume(barrier,r.head);r.check()
    elif name in ("atomic","atomic-mobile"):
        r.add(post("A"));r.run()
        r.add(delete("A"),post("B",""))
        # Block publication at an externally observable write, not a private hook.
        locked="channelmembers" if name=="atomic" else "inbox"
        w.db.sql(f"BEGIN; LOCK TABLE {locked} IN SHARE MODE")
        try:
            w.api.send(json.dumps(dict(op="sync",room=r.room)))
            observe_wait(w.db,w.api,locked,15)
            room=lit(r.room)
            eq(w.db.sql(f"SELECT upto FROM offsets WHERE room={room}"),"1","torn checkpoint")
            eq(w.db.sql(f"SELECT string_agg(post,',' ORDER BY pos) FROM inbox WHERE room={room} AND member='amy'"),"A","torn publication")
            eq(w.db.sql(f"SELECT mentioncount FROM channelmembers WHERE channelid={room} AND userid='amy'"),"1","torn mobile publication")
            w.stop()
        finally:
            w.db.sql("ROLLBACK")
        w.restart();r.run()
    elif name=="gap":
        r.add(post("A"));r.run()
        r.add(post("B"),pos=3);r.run()
        # A worker must consume a complete suffix even if it spans many pages.
        r.add(*(post("extra"+str(i)) for i in range(128)),pos=4)
        w.stop();w.restart()
        r.add(delete("A"),pos=2);r.run(check=False);r.check(64)
        r.add(post("B"),pos=3);r.run(check=False);r.check(64)
    elif name=="read":
        r.add(post("A"),post("B"),read(1),post("C"),read(0))
        r.run()
    elif name=="rebuild":
        r.add(post("A"),read(1),post("B"),read(0))
        r.run("repair")
    elif name=="replay":
        r.add(post("A"));r.run()
        r.add(post("A"),pos=1);r.run()
    elif name=="sidebar":
        eq(w.api.request(dict(op="sidebar",member="no_rooms")),{"rooms":[]},"empty sidebar")
        early=Room(w,"a_room"); late=Room(w,"z_room")
        late.add(post("A","bob"));late.run()
        early.add(post("A"),post("B","amy"));early.run()
        late.check();r.check()
    elif name=="multiple":
        r.add(post("A","amy,bob"),post("B","bob,amy"),post("C",""),post("D","amy"))
        r.run()
        r.add(read(2,"bob"));r.run()
    elif name=="thread":
        r.add(post("A",""),post("B","amy","A"),post("C","bob","A"),post("D"))
        r.run()
        r.add(delete("B"));r.run()
        r.add(delete("A"));r.run()
        r.run("repair")
    elif name=="private":
        r.add(post("A",""),post("B","",author="amy"));r.run()
        r.add(delete("A"));r.run()
    elif name=="restart":
        r.add(post("A"));r.run()
        w.hold(r.room)
        w.stop()
        r.add(delete("A"),post("B"))
        w.restart();r.run()
        w.stop();w.restart();r.check()
    elif name=="overlap":
        other=Room(w,"still_live")
        r.add(post("A"));r.run()
        job=w.hold(r.room)
        other.add(post("A","bob"));other.run()
        r.add(delete("A"),post("B"));r.run()
        w.resume(job,r.head)
        r.check();other.check()
    elif name=="identity":
        for i,(e1,e2) in enumerate(((delete("A"),post("B")),(post("B"),delete("B")))):
            one=Room(w,"history_"+str(i))
            one.add(post("A"),e1,e2,read(0));one.run("repair")
    elif name in ("budget","backlog"):
        budget(w,r,name=="backlog")
    else:
        raise ValueError(name)


def observe_wait(db,pipe,table,deadline):
    def blocked():
        if select.select([pipe.p.stdout],[],[],0)[0]:
            if pipe.p.poll() not in (0,1,2,None):
                raise RuntimeError("container unavailable at barrier")
            raise AssertionError(f"worker responded before accessing {table}")
        return int(db.sql(f"SELECT count(*) FROM pg_locks WHERE relation='{table}'::regclass AND NOT granted"))>0
    try:
        until(blocked,deadline)
    except TimeoutError as exc:
        raise AssertionError("operation did not access "+table+" within the public deadline") from exc


def budget(w,r,backlog):
    if backlog:
        r.add(post("A"));r.run()
        r.add(*(post("P"+str(i)) for i in range(512)),pos=3)
    else:
        r.add(*(post("P"+str(n),"amy" if n%3==0 else "") for n in range(4096)))
        r.run("repair",check=False)
        r.check(128)
    w.db.sql("ANALYZE deliveries;ANALYZE inbox")
    # Stop the client to flush per-backend PostgreSQL statistics before observation.
    def stats():
        w.api.close()
        w.db.pipes.remove(w.api)
        until(lambda:w.db.sql("SELECT count(*) FROM pg_stat_activity WHERE usename='inbox_worker'")=="0",8)
        w.api=w.client()
        return json.loads(w.db.sql("""SELECT json_build_array(
            (SELECT n_tup_ins+n_tup_upd+n_tup_del FROM pg_stat_user_tables WHERE relid='public.inbox'::regclass),
            (SELECT seq_tup_read+idx_tup_fetch FROM pg_stat_user_tables WHERE relid='public.deliveries'::regclass))"""))
    before=stats()
    if not backlog:
        r.add(post("last"))
    r.run(check=False)
    r.check(128)
    after=stats()
    w.cost=dict(inbox_writes=after[0]-before[0],feed_rows=after[1]-before[1])
    if w.cost["feed_rows"]>128 or (not backlog and w.cost["inbox_writes"]>32):
        raise AssertionError("incremental budget "+str(w.cost))


GROUPS=("basic","history","identity","multiple","private","thread","read","rebuild","replay",
        "undercount","gap","restart","atomic","overlap","budget",
        "ahead","late-child","backlog","sidebar","prepare","atomic-mobile")
