"""Only trusted calibration variants. No submitted source is built on the host."""
from pathlib import Path
import hashlib
import os
import shutil
import subprocess
import tempfile
from lab import ROOT, CACHE, architecture

# Every mutation must compile, pass the happy path and fail its named behavioral test.
FAULTS = {
    "wrong-identity": ("worker", "for _, e := range events {", "if repair {for _,late:=range events {upto=late.Pos};events=nil};for _, e := range events {", "overlap"),
    "skip-mirror": ("worker","if err = mirror(tx, room, members);","if initial==upto && !repair { return upto, tx.Commit() }; if err = mirror(tx, room, members);","gap"),
    "early-ready": ("worker","events, err := archive.Load(db, room, 0, 0)", "if err:=ready();err!=nil{return 0,err};ready=func()error{return nil};events, err := archive.Load(db, room, 0, 0)","prepare"),
    "torn-mobile": ("worker","if err = apply(tx, room, members, e, &snapshot);",'if e.Kind=="delete" {if _,err=db.Exec("UPDATE channelmembers SET mentioncount=0 WHERE channelid=$1",room);err!=nil{return 0,err}}; if err = apply(tx, room, members, e, &snapshot);',"atomic-mobile"),
    "late-child": ("publish","s.Removed[e.Post] || s.Removed[e.Parent]","s.Removed[e.Post]","late-child"),
    "ahead": ("publish","member == e.Actor || e.Pos <= s.Seen[member]","member == e.Actor","ahead"),
    "backlog": ("worker","const batchSize = 64","const batchSize = 2048","backlog"),
    "torn": ("worker", "if err = mirror(tx, room, members);", 'if err=tx.Commit();err!=nil{return 0,err}; tx,err=db.Begin();if err!=nil{return 0,err};defer tx.Rollback(); if err = mirror(tx, room, members);', "atomic"),
    "old-counter": ("worker", "return upto, tx.Commit()", "return upto, tx.Commit()", "undercount"),
    "skip-gap": ("worker", "if e.Pos != upto+1 {", "if e.Pos <= upto {", "gap"),
    "stale-repair": ("worker", "for _, e := range events {", "if repair { events=nil }; for _, e := range events {", "overlap"),
    "reads-clear-all": ("publish", "AND pos<=$3", "AND $3::bigint>=0", "read"),
    "read-regression": ("reduce", "max(s.Seen[e.Actor], e.Seen)", "e.Seen", "rebuild"),
    "resurrect-deleted": ("reduce","delete(s.Posts, e.Post)","// old records survive", "history"),
    "cascade": ("publish", "post=$2 OR parent=$2", "post=$2", "thread"),
    "ignore-dm": ("reduce", "return direct ||", "return", "private"),
    "first-target": ("reduce", 'strings.Split(p.Target, ",")', 'strings.Split(p.Target, ",")[:1]', "multiple"),
    "lost-mirror": ("publish", "if err = legacy.Publish", "if s.Count == 0 {continue}; if err = legacy.Publish", "history"),
    "missed-delete": ("worker","if err = apply(tx, room, members, e, &snapshot);", 'if e.Kind=="delete" {upto=e.Pos;continue}; if err = apply(tx, room, members, e, &snapshot);', "restart"),
    "duplicate": ("worker","if err = mirror(tx, room, members);", 'if initial==upto && !repair {_,err=tx.Exec("UPDATE inbox SET tagged=false WHERE room=$1",room); if err!=nil{return 0,err}}; if err = mirror(tx, room, members);', "replay"),
    "rewrite-all": ("worker","snapshot := Projection{", "repair=true; snapshot := Projection{", "budget"),
}

def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()

def materialize(folder, mode):
    shutil.copytree(ROOT/"starter",folder)
    if mode != "starter":
        shutil.copytree(ROOT/"reference",folder,dirs_exist_ok=True)
    if mode in FAULTS:
        if mode=="old-counter":
            shutil.copyfile(ROOT/"starter/internal/legacy/mobile.go",folder/"internal/legacy/mobile.go")
            return
        name,old,new,_=FAULTS[mode]
        file=folder/"internal"/"project"/(name+".go")
        s=file.read_text()
        if s.count(old)!=1:
            raise ValueError((mode,old))
        file.write_text(s.replace(old,new))

def trusted_build(mode):
    if mode not in ("starter","reference",*FAULTS):
        raise ValueError(mode)
    (CACHE/"bin").mkdir(parents=True,exist_ok=True)
    dest=CACHE/"bin"/mode
    env={**os.environ, "GOTOOLCHAIN":"local","GOWORK":"off","CGO_ENABLED":"0",
         "GOCACHE":str(CACHE/"worker-cache"), "GOOS":"linux", "GOARCH":architecture(),
         "GOPROXY":"off","GOENV":"off","GOMAXPROCS":"3","GOFLAGS":"-buildvcs=false"}
    with tempfile.TemporaryDirectory(dir=CACHE) as t:
        src=Path(t)/"worker"
        materialize(src, mode)
        subprocess.run(["go","build","-mod=readonly","-trimpath","-o",dest,"./cmd/inbox"],
                       cwd=src,check=True,env=env)
    return dest

if __name__=="__main__":
    for mode in ("starter","reference",*FAULTS):
        print(mode, digest(trusted_build(mode))[:12],flush=True)
