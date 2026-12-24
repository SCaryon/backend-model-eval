"""Use the actual HTTP server for the old writer and the final mobile observations."""
from checks import Room, Worker, delete, eq, post, provision
from lab import CACHE, Lab, until, frozen_sql
from upstream import Scenario


def verify_live(program, evidence):
    with Lab() as db:
        old=Scenario(db)
        provision(db)
        w=Worker(db, program)
        author,user=old.users[:2]
        rooms={name:Room(w,ch,(user,),dm=name=="dm") for name,ch in old.rooms.items()}
        db.sql(frozen_sql("writer"))
        observed=old.incident()
        evidence["upstream"]=observed
        for name,r in rooms.items():
            expected={"before":[1,1],"after_delete":[1,1],"second_read":[1,1],"still_visible":False}
            eq(observed[name],expected,"reproduce "+name)
            pid=old.initial[name]
            r.add(post(pid,user if name=="group" else "",author=author),delete(pid),present=True)

        def team_mentions():
            return old.api("GET","/users/"+user+"/teams/"+old.team+"/unread",old.tokens[1])["mention_count"]

        evidence["team_before"]=team_mentions()
        for name,r in rooms.items():
            r.run("repair",check=False)
            evidence["repair_"+name]=old.unread(r.room)
            eq(evidence["repair_"+name],[0,0],"original HTTP after "+name+" repair")
            r.check()
        evidence["team_after"]=team_mentions()
        eq(evidence["team_after"],0,"team badge after cleanup")

        group=rooms["group"]
        room=group.room
        first=old.send(room,"@priya A")
        until(lambda:old.unread(room)==[1,1],8)
        group.add(post(first,user,author=author),present=True)
        group.run()
        paused=w.hold(room)
        old.delete(first)
        second=old.send(room,"@priya B")
        until(lambda:old.unread(room)[1]>=2,8)
        group.add(delete(first),post(second,user,author=author),present=True)
        group.run()
        w.resume(paused,group.head)
        group.check()
        eq(old.unread(room),[1,1],"new mention survives late repair")
        evidence["overlap"]={"mobile":[1,1],"points_to":"B","deleted":"A"}

        # The original server alone continues to accept writes, including a delete.
        w.stop()
        old.delete(second)
        third=old.send(room,"@priya C")
        until(lambda:old.unread(room)[1]>=2,8)
        dm=rooms["dm"]
        direct=old.send(dm.room,"Can you check")
        until(lambda:old.unread(dm.room)==[1,1],8)
        w.restart()
        group.add(delete(second),post(third,user,author=author),present=True)
        dm.add(post(direct,"",author=author),present=True)
        for r in (group,dm):
            r.run()
            r.run()
            eq(old.unread(r.room),[1,1],"rollback HTTP")
        eq(team_mentions(),1,"group mention after rollback")
        evidence["rollback"]={"group":[1,1],"dm":[1,1],"group_points_to":"C"}
        w.stop();w.restart()
        for r in (group,dm):
            r.check()
            eq(old.unread(r.room),[1,1],"cold boot")
        evidence["cold_boot"]=True

        # A separate group has two real recipients and a thread. The old
        # service deletes a root and its replies in a single transaction.
        ch=old.channel("support")
        members=tuple(old.users[1:])
        for i in (1,2):
            old.view(ch,i)
        thread=Room(w,ch,members)
        root=old.send(ch,"Support request")
        reply=old.send(ch,"@priya @ben Status?",root)
        thread.add(post(root,"",author=author),post(reply,",".join(members),root,author),present=True)
        def mobile(i):
            out=old.api("GET",f"/users/{old.users[i]}/channels/{ch}/unread",old.tokens[i])
            return [out[k] for k in ("msg_count","mention_count","msg_count_root","mention_count_root")]
        until(lambda:all(mobile(i)[0]>=2 for i in (1,2)),8)
        thread.run()
        for i in (1,2):
            eq(mobile(i),[2,1,1,0],"thread reply counters")
        old.delete(root)
        thread.add(delete(root),delete(reply),present=True)
        thread.run()
        for i in (1,2):
            eq(mobile(i),[0,0,0,0],"thread cascade counters")
        group.check();dm.check()
        evidence["thread"]={"recipients":2,"before":[2,1,1,0],"after":[0,0,0,0]}

if __name__=="__main__":
    import sys
    result={}
    try:
        verify_live(CACHE/"bin"/sys.argv[1],result)
    finally:
        print(result)
