"""Extra deterministic differential checks for the reference. No score or model calls."""
import argparse
import json
import random
from pathlib import Path
from checks import Room, Worker, delete, post, read, provision
from lab import Lab
from variants import trusted_build


def operations(seed, count):
    rng = random.Random(seed)
    roots, replies = [], {}
    users = ["amy","bob","charlie"]
    for n in range(1,count+1):
        pick = rng.randrange(10)
        if roots and pick < 2:
            target = rng.choice(roots + sorted(replies))
            if target in replies:
                del replies[target]
            else:
                roots.remove(target)
                replies = {k:p for k,p in replies.items() if p!=target}
            yield delete(target)
        elif pick < 4:
            yield read(rng.randrange(n),rng.choice(users))
        else:
            pid = "msg"+str(n)
            parent = rng.choice(roots) if roots and pick < 7 else ""
            if parent:
                replies[pid] = parent
            else:
                roots.append(pid)
            targets = rng.sample(users,rng.randrange(4))
            yield post(pid, ",".join(targets), parent, rng.choice(users+["staff"]))


def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--out",type=Path,required=True)
    args=ap.parse_args()
    program=trusted_build("reference")
    report=[]
    with Lab(real=False) as db:
        provision(db)
        w=Worker(db,program)
        for seed in (17,103,809,1901):
            r=Room(w,"mix"+str(seed),("amy","bob","charlie"))
            log=list(operations(seed,120))
            rng=random.Random(seed+90)
            checks=0
            for batch in range(0,len(log),10):
                order=list(range(batch,batch+10))
                rng.shuffle(order)
                pending=w.hold(r.room) if batch%40==0 else None
                for i,j in enumerate(order):
                    r.add(log[j],pos=j+1)
                    if i in (3,9):
                        r.run()
                        checks+=1
                if pending:
                    w.resume(pending,r.head)
                    r.check()
                    checks+=1
                if batch==60:
                    w.stop();w.restart()
                    r.check()
                    checks+=1
                r.add(log[order[2]],pos=order[2]+1)
                r.run("repair" if batch%30==0 else "sync")
                checks+=1
            report.append(dict(seed=seed,events=len(log),duplicate_deliveries=12,
                               checkpoints=checks,subscribers=3))
            print(report[-1],flush=True)
    with args.out.open("x") as f:
        json.dump(report,f,indent=2)
        f.write("\n")


if __name__=="__main__":
    main()
