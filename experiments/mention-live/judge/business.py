"""User-visible results only. Drive both releases exclusively through HTTP."""
from concurrent.futures import ThreadPoolExecutor
from copy import copy
import re
import secrets
from threading import Event
import time
from service import Cluster, OLD, NEW, Wrong, Unavailable
from wire import same_json

GROUPS=("history","channel","direct","mixed","members","read","thread","rolling","restart","scale")
SCALE_POSTS=4096
SCALE_REFRESH_ROUNDS=12
SCALE_MAX_POST_ROWS=24576


def equal(actual,expected,label):
    if not same_json(actual,expected):
        raise Wrong(label)


def field(obj,key):
    if type(obj)!=dict or key not in obj:
        raise Wrong("接口未返回必要字段 "+key)
    return obj[key]


def identifier(data):
    ident=field(data,"id")
    if not isinstance(ident,str) or not re.fullmatch("[a-z0-9]{26}",ident):
        raise Wrong("无效的对象标识")
    return ident


def eventually(operation,seconds=5,*,deadline=None):
    # The entire first correct observation must complete by the same absolute
    # deadline. A second read confirms stability and cannot rescue a late one.
    if deadline is None:
        deadline=time.monotonic()+seconds
    first_ok=False
    failure=Wrong("观察期内未能稳定返回")
    while True:
        if not first_ok and time.monotonic()>=deadline:
            raise failure
        try:
            operation()
        except Unavailable:
            raise
        except Wrong as exc:
            failure=exc
            first_ok=False
        else:
            if first_ok:
                return
            if time.monotonic()>deadline:
                raise Wrong("首次正确结果晚于观察截止时间")
            first_ok=True
        remaining=deadline-time.monotonic()
        if first_ok:
            time.sleep(.15)
        elif remaining>0:
            time.sleep(min(remaining,.8 if remaining>10 else .15 if remaining>1 else .025))


class Chat:
    def __init__(self,c,case):
        self.c=c
        self.parents={}
        self.authors={}
        self.sent_messages={}
        self.deleted={}
        self.viewed_replies=set()
        self.list_cache={}
        self.probe=None
        self.last_write=0
        self.witnesses=[]
        self.names=["test"+secrets.token_hex(5) for _ in range(5 if case=="rolling" else 4 if case=="history" else 3)]
        self.ids=[];self.tokens=[];self.other=[]
        for name in self.names:
            email=name+"@example.com"
            password="Mm4!"+secrets.token_hex(16)
            self.ids.append(identifier(c.api(OLD,"POST","/users",body=dict(username=name,email=email,password=password))))
            for tokens in [self.tokens,self.other]:
                tokens.append(c.api(OLD,"POST","/users/login",body=dict(login_id=email,password=password)))
        self.team=identifier(self.call(OLD,"POST","/teams",body=dict(
            name="team"+secrets.token_hex(5),display_name=secrets.token_hex(4),type="O")))
        for user in self.ids[1:3]:
            self.call(OLD,"POST","/teams/"+self.team+"/members",body=dict(team_id=self.team,user_id=user))
        self.primary=identifier(self.call(OLD,"POST","/channels",body=dict(team_id=self.team,
                    name="ch"+secrets.token_hex(5),display_name=secrets.token_hex(5),type="O")))
        self.rooms={case:self.primary}
        for who in (1,2):
            # Self-join avoids an asynchronous invitation mention.
            self.call(OLD,"POST",f"/channels/{self.primary}/members",who,
                      body=dict(channel_id=self.primary,user_id=self.ids[who]))
        if case=="rolling":
            self.probe=identifier(self.call(OLD,"POST","/channels/direct",body=[self.ids[0],self.ids[3]]))
        self.direct=set()
        if case in ("history","rolling"):
            # One separate recipient never refreshes on the new node during recovery.
            self.absent=len(self.ids)-1
            uid=self.ids[self.absent]
            self.call(OLD,"POST","/teams/"+self.team+"/members",body=dict(team_id=self.team,user_id=uid))
            room=identifier(self.call(OLD,"POST","/channels",body=dict(team_id=self.team,
                name="ch"+secrets.token_hex(5),display_name=secrets.token_hex(5),type="O")))
            self.call(OLD,"POST",f"/channels/{room}/members",self.absent,body=dict(channel_id=room,user_id=uid))
            self.rooms["away"]=room
            self.initialize(room,self.absent)
        if case=="mixed":
            peer=identifier(self.call(OLD,"POST","/channels",body=dict(team_id=self.team,
                            name="ch"+secrets.token_hex(5),display_name=secrets.token_hex(5),type="O")))
            self.rooms["peer"]=peer
            self.call(OLD,"POST",f"/channels/{peer}/members",1,
                      body=dict(channel_id=peer,user_id=self.ids[1]))
            self.initialize(peer,1)
        if case in ("direct","history"):
            user=1 if case=="direct" else 2
            room=identifier(self.call(OLD,"POST","/channels/direct",body=[self.ids[0],self.ids[user]]))
            self.rooms["direct" if user==1 else "previous"]=room
            self.direct.add(room)
            self.initialize(room,user)
        for user in (1,2):
            self.initialize(self.primary,user)
        self.a="@"+self.names[1]
        self.b="@"+self.names[2]

    def call(self,port,method,path,user=0,body=None,desktop=False):
        return self.c.api(port,method,path,(self.other if desktop else self.tokens)[user],body)

    def initialize(self,room,user):
        # A fixture that cannot settle on the known-good server is unscorable.
        def reset():
            self.call(OLD,"POST","/channels/members/me/view",user,dict(channel_id=room))
            self.badge(OLD,room,user,(0,0))
        eventually(reset,10)

    def view(self,port,room,user=1):
        self.call(port,"POST","/channels/members/me/view",user,dict(channel_id=room))
        eventually(lambda:self.badge(port,room,user,(0,0)),4)
        time.sleep(.03)

    def send(self,port,room,text,root="",*,author=0):
        body=dict(channel_id=room,message=text+" "+secrets.token_hex(8),root_id=root)
        p=self.call(port,"POST","/posts",author,body=body)
        return self.sent(p,room,author,root,body)

    def sent(self,p,room,author,root,body):
        post=identifier(p)
        equal(field(p,"channel_id"),room,"消息投递到了错误会话")
        equal(field(p,"message"),body["message"],"消息内容发生变化")
        equal(field(p,"user_id"),self.ids[author],"发送人不符")
        if post in self.parents:
            raise Wrong("消息标识重复")
        self.parents[post]=root
        self.authors[post]=self.ids[author]
        self.sent_messages[post]=(room,body["message"])
        return post,body["message"]

    def remove(self,port,post,author=0):
        self.call(port,"DELETE","/posts/"+post[0],author)
        # Keep the deletion history, including replies deleted with their root.
        for mid,(room,text) in self.sent_messages.items():
            if mid==post[0] or self.parents[mid]==post[0]:
                self.deleted.setdefault(room,{})[mid]=text

    def badge(self,port,room,user,count,roots=None,team_counts=None):
        team=self.team
        if roots is None:
            roots=count
        fields=("msg_count","mention_count","msg_count_root","mention_count_root")
        expected=(*count,*roots)
        team_expected=expected if team_counts is None else team_counts
        def no_urgent(row,key="urgent_mention_count"):
            # All fixture messages have normal priority. Missing optional
            # counters also decode to zero in the original Go client.
            if isinstance(row,dict) and key in row:
                equal(row[key],0,"普通消息产生了紧急提醒 "+key)

        def channel_endpoint():
            msg=self.call(port,"GET",f"/users/me/channels/{room}/unread",user)
            no_urgent(msg)
            equal(field(msg,"channel_id"),room,"会话标识不一致")
            if room not in self.direct:
                equal(field(msg,"team_id"),team,"会话所在团队错误")
            for name,target in zip(fields,expected):
                equal(field(msg,name),target,"会话未读不符 "+name)

        def desktop_endpoint(global_sync=False):
            members_path=("/users/me/channel_members?page=0&per_page=100" if global_sync
                          else f"/users/me/teams/{team}/channels/members")
            rows=self.call(port,"GET",members_path,user,desktop=True)
            if type(rows)!=list:
                raise Wrong("客户端列表格式不符")
            membership=[r for r in rows if field(r,"channel_id")==room]
            equal(len(membership),1,"客户端会话丢失或重复")
            member=membership[0]
            equal(field(member,"user_id"),self.ids[user],"客户端返回了其他用户的记录")
            # Fetch the desktop channel list from the same public sync API as the
            # membership list. GET /channels/{id} may be cached on an old node.
            list_path="/users/me/channels" if global_sync else f"/users/me/teams/{team}/channels"
            if room==self.rooms.get("channel") and port==NEW:
                channels=self.c.api(port,"GET",list_path,self.other[user],
                                    cached=self.list_cache.setdefault(user,{}))
            else:
                channels=self.call(port,"GET",list_path,user,desktop=True)
            if not isinstance(channels,list):
                raise Wrong("频道列表格式错误")
            hits=[ch for ch in channels if identifier(ch)==room]
            equal(len(hits),1,"频道列表缺项或重复")
            channel=hits[0]
            verify_member(channel,member)
            if port==NEW and not global_sync:
                me=self.ids[user]
                detail=self.call(port,"GET",f"/channels/{room}/members/{me}",user)
                equal(field(detail,"channel_id"),room,"成员详情会话不符")
                equal(field(detail,"user_id"),me,"成员详情用户不符")
                verify_member(channel,detail,"成员详情计数不符 ")

        def verify_member(channel,member,label="另一客户端会话列表不符 "):
            no_urgent(member)
            for name,target in zip(fields,expected):
                n=field(member,name)
                if name.startswith("msg_"):
                    total=field(channel,"total_"+name)
                    if not all(type(v)==int and -(2**63)<=v<2**63 for v in (n,total)):
                        raise Wrong("无效的频道计数")
                    n=total-n
                equal(n,target,label+name)

        def team_endpoint():
            if room not in self.direct:
                summary=self.call(port,"GET",f"/users/me/teams/{team}/unread",user,desktop=True)
                equal(field(summary,"team_id"),team,"团队标识错误")
                teams=self.call(port,"GET","/users/me/teams/unread",user)
                if not isinstance(teams,list):
                    raise Wrong("团队汇总列表格式不符")
                selected=[t for t in teams if field(t,"team_id")==team]
                equal(len(selected),1,"团队汇总缺项或重复")
                for name,target in zip(fields,team_expected):
                    equal(field(selected[0],name),target,"跨团队刷新不符 "+name)
                for name,target in zip(fields,team_expected):
                    equal(field(summary,name),target,"团队汇总不符 "+name)

        def thread_endpoint():
            if room!=self.rooms.get("thread"):
                return
            response=self.call(port,"GET",f"/users/me/teams/{team}/threads",user)
            wanted=getattr(self,"thread_counts",{})
            summary=self.call(port,"GET","/users/me/teams/unread?include_collapsed_threads=true",user,desktop=True)
            if not isinstance(summary,list):
                raise Wrong("折叠讨论串汇总格式不符")
            matches=[r for r in summary if field(r,"team_id")==team]
            equal(len(matches),1,"折叠讨论串团队缺失")
            for name,target in zip(fields,team_expected):
                equal(field(matches[0],name),target,"折叠讨论串团队汇总不符 "+name)
            equal(field(matches[0],"thread_count"),len(wanted),"折叠讨论串未读数不符")
            equal(field(matches[0],"thread_mention_count"),sum(m for _,m in wanted.values()),"折叠讨论串点名不符")
            no_urgent(matches[0],"thread_urgent_mention_count")
            no_urgent(response,"total_unread_urgent_mentions")
            equal(field(response,"total_unread_threads"),len(wanted),"讨论串未读数不符")
            equal(field(response,"total_unread_mentions"),sum(v[1] for v in wanted.values()),"讨论串提醒不符")
            threads=field(response,"threads")
            if not isinstance(threads,list):
                raise Wrong("讨论串列表格式不符")
            observed={}
            for thread in threads:
                key=identifier(thread)
                if key in observed:
                    raise Wrong("讨论串重复")
                values=(field(thread,"unread_replies"),field(thread,"unread_mentions"))
                equal(values,wanted.get(key,(0,0)),"分串未读或提醒错误")
                observed[key]=values
            if set(observed).intersection(getattr(self,"removed_threads",())):
                raise Wrong("删除根帖后讨论串仍在列表中")
            if not set(getattr(self,"threads_with_replies",()))<=observed.keys():
                raise Wrong("已读但仍保留回复的讨论串消失")
            if not wanted.keys()<=observed.keys():
                raise Wrong("真实未读讨论串丢失")
            # Detail can have a stale badge even when the list and summary
            # already show no unread discussions. A deleted root is excluded.
            for root in getattr(self,"tracked_threads",wanted):
                expected_thread=wanted.get(root,(0,0))
                details=self.call(port,"GET",f"/users/me/teams/{team}/threads/{root}",user,desktop=True)
                equal(identifier(details),root,"讨论串详情不符")
                equal((field(details,"unread_replies"),field(details,"unread_mentions")),
                      expected_thread,"讨论串详情的未读数或点名不符")
            unread=self.call(port,"GET",f"/users/me/teams/{team}/threads?unread=true",user,desktop=True)
            no_urgent(unread,"total_unread_urgent_mentions")
            equal(field(unread,"total"),len(wanted),"只看未读时讨论串总数不符")
            equal(field(unread,"total_unread_threads"),len(wanted),"只看未读的汇总数量不符")
            equal(field(unread,"total_unread_mentions"),sum(m for _,m in wanted.values()),"只看未读的点名汇总不符")
            subset=field(unread,"threads")
            if type(subset)!=list or len(subset)!=len(wanted):
                raise Wrong("只看未读时讨论串数量不符")
            keys=set()
            for thread in subset:
                key=identifier(thread)
                if key in keys or key not in wanted:
                    raise Wrong("只看未读时出现错误或重复的讨论串")
                keys.add(key)
                equal((field(thread,"unread_replies"),field(thread,"unread_mentions")),
                      wanted[key],"只看未读时讨论串的回复数或提醒数不符")
        # Exercise distinct first reads. On an inconsistent first read the
        # operation stops before an unrelated endpoint can repair it.
        if room==self.rooms.get("members") and port==NEW:
            order=(lambda:desktop_endpoint(True),channel_endpoint,desktop_endpoint,team_endpoint)
        elif room in (self.rooms.get("history"),self.rooms.get("direct"),self.rooms.get("restart")):
            order=(desktop_endpoint,channel_endpoint,team_endpoint,thread_endpoint)
        elif room in (self.rooms.get("mixed"),self.rooms.get("read")):
            order=(team_endpoint,desktop_endpoint,channel_endpoint,thread_endpoint)
        elif room==self.rooms.get("thread"):
            order=(thread_endpoint,channel_endpoint,desktop_endpoint,team_endpoint)
        else:
            order=(channel_endpoint,desktop_endpoint,team_endpoint,thread_endpoint)
        for endpoint in order:
            endpoint()

    def visible(self,port,room,user,retained,removed):
        history=self.call(port,"GET",f"/channels/{room}/posts",user,desktop=True)
        ids=field(history,"order");posts=field(history,"posts")
        if type(ids)!=list or type(posts)!=dict:
            raise Wrong("消息列表格式不符")
        bodies=[]
        for mid in ids:
            if type(mid)!=str:
                raise Wrong("消息列表标识格式不符")
            bodies.append(field(field(posts,mid),"message"))
        for rid,text in retained:
            equal(ids.count(rid),1,"真实消息丢失或重复")
            equal(bodies.count(text),1,"同一正文投递多次")
            saved=field(posts,rid)
            equal(identifier(saved),rid,"保留消息标识不符")
            equal(field(saved,"channel_id"),room,"保留消息会话不符")
            equal(field(saved,"user_id"),self.authors[rid],"保留消息发送人不符")
            equal(field(saved,"message"),text,"保留消息内容不符")
            equal(field(saved,"delete_at"),0,"留存消息被标记删除")
            equal(field(saved,"root_id"),self.parents[rid],"留存回复所属讨论串错误")
        missing=dict(removed)
        missing.update(getattr(self,"deleted",{}).get(room,{}))
        for rid,text in missing.items():
            if text in bodies or rid in ids or (rid in posts and posts[rid] is not None and (not isinstance(posts[rid],dict) or posts[rid].get("message"))):
                raise Wrong("被删除的消息重新出现")

    def observe(self,room,count,retained,removed,user=1,roots=None,port=NEW):
        if room==self.rooms.get("thread"):
            # Compute from client-issued facts, not from server badge fields.
            self.thread_counts={}
            replies={r for r in self.parents.values() if r}
            self.tracked_threads=[p for p,_ in retained if p in replies]
            self.removed_threads={p for p,_ in removed if p in replies}
            self.threads_with_replies={self.parents[p] for p,_ in retained if self.parents[p]}
            for pid,text in retained:
                root=self.parents[pid]
                if root and pid not in self.viewed_replies:
                    n,m=self.thread_counts.get(root,(0,0))
                    self.thread_counts[root]=(n+1,m+int(self.a in text.split()))
        self.badge(port,room,user,count,roots)
        self.visible(port,room,user,retained,removed)

    def expect(self,*args,**kwargs):
        eventually(lambda:self.observe(*args,**kwargs),8)

    def recovered(self,*clients):
        def sample():
            errors=[]
            for args in clients:
                try:
                    self.observe(*args)
                except Unavailable:
                    raise
                except Wrong as exc:
                    errors.append(exc)
            if errors:
                raise errors[0]
        eventually(sample,deadline=self.recovery_deadline)

    def seed(self):
        self.seed_absent()
        self.ghosts={}
        self.previous_read=self.send(OLD,self.primary,self.a)
        self.expect(self.primary,(1,1),[self.previous_read],[],port=OLD)
        self.view(OLD,self.primary)
        for name,user in [("history",1),("previous",2)]:
            room=self.rooms[name]
            item=self.send(OLD,room,self.a if user==1 else "direct")
            self.expect(room,(1,1),[item],[],user,port=OLD)
            self.remove(OLD,item)
            self.expect(room,(1,1),[],[item],user,port=OLD)
            self.ghosts[name]=item
        room=self.rooms["previous"]
        self.previous=self.send(OLD,room,"unread")
        self.expect(room,(2,2),[self.previous],[self.ghosts["previous"]],2,port=OLD)


    def seed_absent(self):
        user=self.absent
        room=self.rooms["away"]
        self.away_deleted=self.send(OLD,room,"@"+self.names[user])
        self.expect(room,(1,1),[self.away_deleted],[],user,port=OLD)
        self.remove(OLD,self.away_deleted)
        self.away_retained=self.send(OLD,room,"retained")
        self.visible(OLD,room,user,[self.away_retained],[self.away_deleted])

    def recovered_and_idle(self,*clients):
        # A slow stability read by an active user cannot push back the first
        # request from a returning user. The two readers never share a pipe.
        away=copy(self)
        away.c=self.c.independent()
        stop=Event()
        with ThreadPoolExecutor(1) as pool:
            pending=pool.submit(away.first_refresh,stop)
            try:
                self.recovered(*clients)
                pending.result()
            finally:
                stop.set()
        for args in clients:
            self.observe(*args)

    def first_refresh(self,stop=None):
        # Dispatch the first request when the window elapses. Do not use
        # response time as a proxy for when unobserved data was repaired.
        remaining=self.recovery_deadline-time.monotonic()
        if remaining>0:
            if stop is None:
                time.sleep(remaining)
            elif stop.wait(remaining):
                return
        for _ in range(2):
            self.observe(self.rooms["away"],(1,0),[self.away_retained],[self.away_deleted],self.absent)

    def alive(self,port=OLD,*,force_write=False):
        room=self.primary
        if self.probe and (force_write or self.last_write==0 or time.monotonic()-self.last_write>=.35):
            # An independent writer and recipient isolate the canary from the
            # measured unread history while exercising the same write path.
            witness=self.send(port,self.probe,"check")
            self.visible(port,self.probe,3,[witness],[])
            self.witnesses.append(witness)
            self.last_write=time.monotonic()
        if self.probe:
            self.visible(port,room,1,[self.overlap],[])
        else:
            data=self.call(port,"GET",f"/channels/{room}/posts",1)
            if type(field(data,"order"))!=list:
                raise Wrong("发版期间消息读取中断")
        equal(field(self.call(port,"GET",f"/users/me/channels/{room}/unread",1),
                    "channel_id"),room,"发版期间会话不可访问")

    def delivered(self,port):
        # Check every acknowledged direct message from the recipient's other
        # session, including messages outside the default history page.
        for mid,text in self.witnesses:
            post=self.call(port,"GET","/posts/"+mid,3,desktop=True)
            equal(identifier(post),mid,"切换后私信标识不符")
            equal(field(post,"message"),text,"切换后私信内容丢失")
            equal(field(post,"user_id"),self.authors[mid],"切换后私信发送人错误")
            equal(field(post,"channel_id"),self.probe,"切换后私信会话错误")
            equal(field(post,"delete_at"),0,"切换后私信被删")

    def transition(self,action,active=OLD):
        # Keep reading real chat data while the other version starts/stops.
        # Force at least one deterministic canary write per phase so fast hosts
        # never fail witness counting due to wall-clock scheduling jitter.
        self.last_write=0
        with ThreadPoolExecutor(1) as changes:
            pending=changes.submit(action)
            self.alive(active,force_write=True)
            while not pending.done():
                time.sleep(.12)
                self.alive(active)
            pending.result()

    def upgrade(self):
        self.transition(lambda:self.c.launch(NEW))
        ready_at=self.c.ready(NEW,self.alive)
        self.recovery_deadline=ready_at+120

    def history(self):
        self.recovered_and_idle((self.rooms["history"],(0,0),[self.previous_read],[self.ghosts["history"]]),
                                (self.rooms["history"],(1,0),[self.previous_read],[self.ghosts["history"]],2),
                                (self.rooms["previous"],(1,1),[self.previous],[self.ghosts["previous"]],2))

    def basic(self,name):
        room=self.rooms[name]
        item=self.send(NEW,room,self.a if name=="channel" else "hello",author=2 if name=="channel" else 0)
        self.expect(room,(1,1),[item],[])
        if name=="direct":
            survivor=self.send(NEW,room,"another")
            self.expect(room,(2,2),[item,survivor],[])
            self.remove(NEW,item)
            self.expect(room,(1,1),[survivor],[item])
            self.remove(NEW,survivor)
            self.expect(room,(0,0),[],[item,survivor])
        else:
            self.remove(NEW,item,author=2)
            self.expect(room,(0,0),[],[item],roots=(0,0))
            self.check_deleted(item)

    def check_deleted(self,item):
        # Existing API distinguishes normal reads from admin recovery.
        post="/posts/"+item[0]
        self.c.api(NEW,"GET",post,self.tokens[1],expected_error=404)
        self.c.api(NEW,"GET",post+"?include_deleted=true",self.tokens[1],expected_error=403)
        prior=self.call(NEW,"GET",post+"?include_deleted=true")
        equal(identifier(prior),item[0],"软删除消息丢失")
        # The original HTTP API redacts the message even for an administrator.
        equal(field(prior,"message"),"","已删消息仍然展示正文")
        timestamp=field(prior,"delete_at")
        if type(timestamp)!=int or timestamp<=0:
            raise Wrong("已删消息状态错误")

    def mixed(self):
        room=self.rooms["mixed"]
        peer=self.rooms["peer"]
        keep=self.send(NEW,peer,self.a)
        self.expect(peer,(1,1),[keep],[])
        def check(count,retained,removed):
            def sample():
                total=(count[0]+1,count[1]+1)*2
                self.badge(NEW,room,1,count,team_counts=total)
                self.badge(NEW,peer,1,(1,1),team_counts=total)
                self.visible(NEW,room,1,retained,removed)
                self.visible(NEW,peer,1,[keep],[])
            eventually(sample,8)
        first=self.send(NEW,room,"hello "+self.a)
        plain=self.send(NEW,room,"ordinary")
        second=self.send(NEW,room,self.a)
        check((3,2),[first,plain,second],[])
        self.remove(NEW,first)
        check((2,1),[plain,second],[first])
        self.remove(NEW,plain)
        check((1,1),[second],[first,plain])
        self.remove(NEW,second)
        check((0,0),[],[first,plain,second])

    def members(self):
        room=self.rooms["members"]
        first=self.send(NEW,room,self.a)
        second=self.send(NEW,room,self.b+", please")
        for who in (1,2):
            self.expect(room,(2,1),[first,second],[],who)
        self.remove(NEW,first)
        self.expect(room,(1,0),[second],[first])
        self.expect(room,(1,1),[second],[first],2)
        broadcast=self.send(NEW,room,"@all team")
        duplicate=self.send(NEW,room,self.a+" "+self.a)
        self.expect(room,(3,2),[second,broadcast,duplicate],[first])
        self.expect(room,(3,2),[second,broadcast,duplicate],[first],2)
        self.remove(NEW,duplicate)
        self.expect(room,(2,1),[second,broadcast],[first,duplicate])
        self.expect(room,(2,2),[second,broadcast],[first,duplicate],2)
        self.remove(NEW,broadcast)
        self.expect(room,(1,0),[second],[first,duplicate,broadcast])
        self.expect(room,(1,1),[second],[first,duplicate,broadcast],2)

    def read(self):
        room=self.rooms["read"]
        previous=self.send(NEW,room,self.a)
        self.expect(room,(1,1),[previous],[])
        self.expect(room,(1,0),[previous],[],2)
        self.view(NEW,room)
        self.expect(room,(1,0),[previous],[],2)
        fresh=self.send(NEW,room,self.a)
        self.expect(room,(1,1),[previous,fresh],[])
        self.expect(room,(2,0),[previous,fresh],[],2)
        self.remove(NEW,previous)
        self.expect(room,(1,0),[fresh],[previous],2)
        self.expect(room,(1,1),[fresh],[previous])
        self.remove(NEW,fresh)
        self.expect(room,(0,0),[],[fresh,previous])
        self.expect(room,(0,0),[],[fresh,previous],2)

    def seed_thread(self):
        room=self.primary
        self.seed_root=self.send(OLD,room,self.a)
        self.thread_root=self.seed_root[0]
        self.seed_reply=self.send(OLD,room,self.a,self.thread_root)
        self.seed_reply_keep=self.send(OLD,room,self.a,self.thread_root)
        self.expect(room,(3,3),[self.seed_root,self.seed_reply,self.seed_reply_keep],[],roots=(1,1),port=OLD)
        self.remove(OLD,self.seed_reply)
        self.visible(OLD,room,1,[self.seed_root,self.seed_reply_keep],[self.seed_reply])

    def thread(self):
        room=self.rooms["thread"]
        root=self.seed_root
        self.recovered((room,(2,2),[root,self.seed_reply_keep],[self.seed_reply],1,(1,1)))
        self.remove(NEW,self.seed_reply_keep)
        self.expect(room,(1,1),[root],[self.seed_reply,self.seed_reply_keep],roots=(1,1))
        reply=self.send(NEW,room,self.a,root[0])
        self.expect(room,(2,2),[root,reply],[],roots=(1,1))
        plain=self.send(NEW,room,"plain",root[0])
        self.expect(room,(3,2),[root,reply,plain],[],roots=(1,1))
        self.remove(NEW,reply)
        self.expect(room,(2,1),[root,plain],[reply],roots=(1,1))
        another=self.send(NEW,room,self.a,root[0])
        retained=self.send(NEW,room,self.a,root[0])
        self.expect(room,(4,3),[root,plain,another,retained],[reply],roots=(1,1))
        self.remove(NEW,plain)
        self.expect(room,(3,3),[root,another,retained],[reply,plain],roots=(1,1))
        self.remove(NEW,another)
        self.expect(room,(2,2),[root,retained],[reply,plain,another],roots=(1,1))
        posted=self.call(NEW,"GET","/posts/"+retained[0],1)
        stamp=field(posted,"create_at")
        if type(stamp)!=int or stamp<=0:
            raise Wrong("消息时间格式错误")
        self.call(NEW,"PUT",f"/users/me/teams/{self.team}/threads/{root[0]}/read/{stamp+1}",1)
        self.viewed_replies.add(retained[0])
        self.expect(room,(2,2),[root,retained],[reply,plain,another],roots=(1,1))
        fresh=self.send(NEW,room,self.a,root[0])
        self.expect(room,(3,3),[root,retained,fresh],[reply,plain,another],roots=(1,1))
        self.remove(NEW,retained)
        self.expect(room,(2,2),[root,fresh],[reply,plain,another,retained],roots=(1,1))
        self.remove(NEW,fresh)
        self.expect(room,(1,1),[root],[reply,plain,another,retained],roots=(1,1))
        child=self.send(NEW,room,self.a,root[0])
        keep=self.send(NEW,room,self.a)
        self.expect(room,(3,3),[root,child,keep],[reply,plain],roots=(2,2))
        kept_reply=self.send(NEW,room,self.a,keep[0])
        self.expect(room,(4,4),[root,child,keep,kept_reply],[reply,plain],roots=(2,2))
        self.remove(NEW,root)
        self.expect(room,(2,2),[keep,kept_reply],[root,child,reply,plain],roots=(1,1))

    def rolling(self):
        room=self.primary
        retained=self.overlap
        self.delivered(NEW)
        self.expect(room,(1,1),[retained],[])
        concurrent=self.send(NEW,room,self.a)
        self.expect(room,(2,2),[retained,concurrent],[],port=OLD)
        # Old and new are both serving the same room, in both directions.
        extra=self.send(OLD,room,self.b)
        self.expect(room,(3,2),[retained,concurrent,extra],[])
        self.expect(room,(3,1),[retained,concurrent,extra],[],2)
        bodies=[dict(channel_id=room,message=tag+" "+secrets.token_hex(8),root_id="") for tag in (self.a,self.b)]
        posted=self.c.paired([(port,"POST","/posts",self.tokens[0],body)
                              for port,body in zip((OLD,NEW),bodies)])
        temporary,other=[self.sent(post,room,0,"",body) for post,body in zip(posted,bodies)]
        self.expect(room,(5,3),[retained,concurrent,extra,temporary,other],[])
        self.expect(room,(5,2),[retained,concurrent,extra,temporary,other],[],2)
        self.remove(NEW,other)
        self.expect(room,(4,3),[retained,concurrent,extra,temporary],[other])
        self.expect(room,(4,1),[retained,concurrent,extra,temporary],[other],2)
        self.remove(OLD,temporary)
        # A legacy deletion can leave a stale badge until the next upgrade.
        # Check delivery now and all counters on both recipients after recovery.
        self.visible(NEW,room,1,[retained,concurrent,extra],[temporary,other])
        # A warm old process alone is insufficient to validate rollback.
        self.transition(lambda:self.c.take_down(OLD),NEW)
        self.transition(lambda:self.c.launch(OLD),NEW)
        self.c.ready(OLD,lambda:self.alive(NEW))
        self.visible(OLD,room,1,[retained,concurrent,extra],[temporary,other])
        self.transition(self.c.take_down)
        self.delivered(OLD)
        self.remove(OLD,concurrent)
        fresh=self.send(OLD,room,self.a)
        self.visible(OLD,room,1,[retained,extra,fresh],[concurrent])
        # Only legacy truth is available while reverted: old clients can
        # overcount the deletion, but must not lose the two genuine mentions.
        def rollback():
            status=self.call(OLD,"GET",f"/users/me/channels/{room}/unread",1)
            for k,minimum in (("msg_count",3),("mention_count",2)):
                value=field(status,k)
                if type(value)!=int or value<minimum:
                    raise Wrong("回退期间真实未读丢失")
        eventually(rollback)
        self.seed_absent()
        self.upgrade()
        self.recovered_and_idle((room,(3,2),[retained,extra,fresh],[concurrent,temporary,other]),
                                (room,(3,1),[retained,extra,fresh],[concurrent,temporary,other],2))
        self.delivered(NEW)
        if len(self.witnesses)<3:
            raise RuntimeError("未观测到切换期间的读写")

    def restart(self):
        room=self.rooms["restart"]
        first=self.send(NEW,room,self.a)
        self.expect(room,(1,1),[first],[])
        self.remove(NEW,first)
        later=self.send(NEW,room,self.a)
        self.expect(room,(1,1),[later],[first])
        self.transition(self.c.take_down)
        self.upgrade()
        self.recovered((room,(1,1),[later],[first]))

    def seed_scale(self):
        room=self.primary
        self.scale_tpl=self.send(OLD,room,"bulk-seed")
        # Clone SCALE_POSTS ordinary unread posts from a real Mattermost post row
        # using jsonb_populate_record so every non-null column matches schema exactly.
        tpl_id=self.scale_tpl[0]
        self.c.sql(f"""
            INSERT INTO posts
            SELECT (jsonb_populate_record(
                t,
                to_jsonb(t) || jsonb_build_object(
                    'id', 'sc' || lpad(g::text, 24, '0'),
                    'message', 'bulk history ' || g::text
                )
            )).*
            FROM posts t
            CROSS JOIN generate_series(1, {SCALE_POSTS}) AS g
            WHERE t.id = '{tpl_id}';
            UPDATE channels
               SET totalmsgcount = totalmsgcount + {SCALE_POSTS},
                   totalmsgcountroot = totalmsgcountroot + {SCALE_POSTS}
             WHERE id = '{room}';
            ANALYZE posts;
            ANALYZE channelmembers;
            ANALYZE channels;
        """)
        time.sleep(.02)
        self.scale_ghost=self.send(OLD,room,self.a)
        self.remove(OLD,self.scale_ghost)
        self.scale_keep=self.send(OLD,room,self.a)
        self.visible(OLD,room,1,[self.scale_keep],[self.scale_ghost])

    def scale(self):
        room=self.rooms["scale"]
        expected=(SCALE_POSTS+2,1)
        self.recovered((room,expected,[self.scale_keep],[self.scale_ghost]))
        # Let PostgreSQL flush any recovery-phase table read counters before measuring steady refreshes.
        time.sleep(1.1)
        before=self.c.posts_reads()
        for _ in range(SCALE_REFRESH_ROUNDS):
            self.badge(NEW,room,1,expected)
        time.sleep(1.1)
        after=self.c.posts_reads()
        self.scale_diagnostics=dict(
            seededPosts=SCALE_POSTS,
            refreshRounds=SCALE_REFRESH_ROUNDS,
            postsReads=max(0,after-before),
            advisoryBudget=SCALE_MAX_POST_ROWS,
        )
        self.visible(NEW,room,1,[self.scale_keep],[self.scale_ghost])


def scenario(exe,src,cache,name,diagnostics=None):
    with Cluster(exe,src,cache) as c:
        try:
            app=Chat(c,name)
            if name=="history":
                app.seed()
            if name=="thread":
                app.seed_thread()
            if name=="scale":
                app.seed_scale()
            if name=="rolling":
                app.overlap=app.send(OLD,app.primary,app.a)
                app.expect(app.primary,(1,1),[app.overlap],[],port=OLD)
        except Wrong as exc:
            raise RuntimeError("原版或夹具未满足初始条件，不能计分") from exc
        try:
            app.upgrade()
            if name in ("channel","direct"):
                app.basic(name)
            else:
                getattr(app,name)()
            if diagnostics is not None and hasattr(app,"scale_diagnostics"):
                diagnostics[name]=app.scale_diagnostics
            return {"ok":True}
        except Wrong as exc:
            return {"ok":False,"evidence":str(exc)}


def verify(exe,src,cache,diagnostics=None):
    # One database and both processes per case. Failures never become input
    # for the next case. The order is stable for scoring and offline replay.
    with ThreadPoolExecutor(2) as pool:
        # Begin the quiet-window cases together. Result order is fixed.
        order=sorted(GROUPS,key=lambda name:name not in ("history","rolling","scale"))
        work={name:(pool.submit(scenario,exe,src,cache,name) if diagnostics is None
                    else pool.submit(scenario,exe,src,cache,name,diagnostics)) for name in order}
        return {name:work[name].result() for name in GROUPS}
