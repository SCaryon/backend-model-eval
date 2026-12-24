"""Deterministic outcome checks. No network, containers or external clients."""
import sys
from pathlib import Path
import unittest
from unittest.mock import patch

HERE=Path(__file__).resolve().parent
sys.path[:0]=[str(HERE/'judge'),str(HERE.parent/'bench')]
from business import Chat, NEW, Wrong, Unavailable, eventually
import business


class PublicResult(unittest.TestCase):
    def fixture(self):
        c=object.__new__(Chat)
        c.primary=room='c'*26
        c.rooms={'history':room}
        c.team='t'*26
        c.direct=set()
        c.ids=['a'*26,'b'*26]
        self.msg={'team_id':c.team,'channel_id':room,'msg_count':1,'msg_count_root':1,'mention_count':1,'mention_count_root':1}
        self.member=dict(self.msg,user_id=c.ids[1],msg_count=11,msg_count_root=10)
        self.summary=dict(self.msg,team_id=c.team)
        self.channel=dict(id=room,total_msg_count=12,total_msg_count_root=11)
        self.keep='n'*26
        c.parents={self.keep:''}
        c.authors={self.keep:c.ids[0]}
        self.history={'order':[self.keep],'posts':{self.keep:{'id':self.keep,'channel_id':room,'message':'good','user_id':c.ids[0],'delete_at':0,'root_id':''}}}
        self.routes={'/users/me/teams/unread':[self.summary],f'/users/me/channels/{room}/unread':self.msg,
          f'/users/me/teams/{c.team}/channels/members':[self.member],
          f'/users/me/teams/{c.team}/channels':[self.channel],f'/users/me/teams/{c.team}/unread':self.summary,
          f'/channels/{room}/posts':self.history}
        self.routes[f"/channels/{room}/members/{c.ids[1]}"]=dict(self.member)
        c.call=lambda port,method,path,user,**kwargs:self.routes[path]
        return c

    def test_unrelated_identity_and_summary_are_rejected(self):
        for key,field,wrong in [('member','user_id','other'),('summary','team_id','other'),
             ('msg','mention_count',True),('msg','mention_count_root',0),('member','mention_count_root',0),
             ('member','msg_count',13),('channel','total_msg_count_root',13),('summary','msg_count',999),
             ('summary','mention_count',0),('summary','mention_count_root',0)]:
            with self.subTest(key=key,field=field):
                c=self.fixture()
                c.badge(NEW,c.primary,1,(1,1))
                getattr(self,key)[field]=wrong
                with self.assertRaises(Wrong):
                    c.badge(NEW,c.primary,1,(1,1))

    def test_deleted_body_and_surviving_item(self):
        c=self.fixture()
        def validate():
            c.visible(NEW,c.primary,1,[(self.keep,'good')],[('removed','private')])
        validate()
        self.history['posts']['removed']={'message':'private'}
        with self.assertRaises(Wrong):validate()
        self.history['posts']['removed']={'message':''}
        validate()
        self.history['posts'][self.keep]['message']='old'
        with self.assertRaises(Wrong):validate()

    def test_desktop_does_not_require_mobile_as_a_warmup(self):
        c=self.fixture()
        log=[]
        self.member["mention_count"]=2
        def read(port,method,path,user,**kwargs):
            if path==f"/users/me/channels/{c.primary}/unread":
                self.member["mention_count"]=1
            log.append(path)
            return self.routes[path]
        c.call=read
        with self.assertRaises(Wrong):
            c.badge(NEW,c.primary,1,(1,1))
        self.assertNotIn(f"/users/me/channels/{c.primary}/unread",log)

    def test_thread_totals_and_individual_rows(self):
        c=self.fixture()
        c.rooms={"thread":c.primary}
        self.routes['/users/me/teams/unread?include_collapsed_threads=true']=[dict(self.summary,thread_count=0,thread_mention_count=0)]
        self.routes[f'/users/me/teams/{c.team}/threads']={
            'total_unread_threads':1,'total_unread_mentions':0,'threads':[]}
        with self.assertRaises(Wrong):
            c.badge(NEW,c.primary,1,(1,1))
        self.routes[f'/users/me/teams/{c.team}/threads']={
            'total_unread_threads':0,'total_unread_mentions':0,'threads':[{'unread_replies':1,'unread_mentions':0}]}
        with self.assertRaises(Wrong):
            c.badge(NEW,c.primary,1,(1,1))

    def test_another_identity_cannot_replace_a_message(self):
        c=self.fixture()
        row=self.history["posts"][self.keep]
        row["user_id"]=c.ids[1]
        with self.assertRaises(Wrong):
            c.visible(NEW,c.primary,1,[(self.keep,"good")],[])
        row["user_id"]=c.ids[0]
        duplicate="d"*26
        self.history["order"].append(duplicate)
        self.history["posts"][duplicate]=dict(row,id=duplicate)
        with self.assertRaises(Wrong):
            c.visible(NEW,c.primary,1,[(self.keep,"good")],[])

    def test_same_thread_does_not_clear_remaining_mentions(self):
        c=self.fixture()
        c.rooms={"thread":c.primary}
        root="r"*26
        c.thread_counts={root:(1,1)}
        thread=dict(id=root,unread_mentions=1,unread_replies=1)
        self.routes['/users/me/teams/unread?include_collapsed_threads=true']=[
            dict(self.summary,thread_count=1,thread_mention_count=1)]
        self.routes[f"/users/me/teams/{c.team}/threads"]={
            'total_unread_threads':1,'total_unread_mentions':1,'threads':[thread]}
        self.routes[f"/users/me/teams/{c.team}/threads/{root}"]=dict(thread,unread_mentions=0)
        with self.assertRaisesRegex(Wrong,"讨论串详情"):
            c.badge(NEW,c.primary,1,(1,1))

    def test_empty_thread_must_also_have_no_mentions_in_detail(self):
        c=self.fixture()
        c.rooms={"thread":c.primary}
        root="t"*26
        c.thread_counts={}
        c.tracked_threads=[root]
        self.routes['/users/me/teams/unread?include_collapsed_threads=true']=[
            dict(self.summary,thread_count=0,thread_mention_count=0)]
        self.routes[f"/users/me/teams/{c.team}/threads"]={
            'total_unread_threads':0,'total_unread_mentions':0,'threads':[]}
        filtered={'threads':[],'total':0,'total_unread_threads':0,'total_unread_mentions':0}
        self.routes[f"/users/me/teams/{c.team}/threads?unread=true"]=filtered
        detail=dict(id=root,unread_mentions=1,unread_replies=0)
        self.routes[f"/users/me/teams/{c.team}/threads/{root}"]=detail
        with self.assertRaisesRegex(Wrong,"讨论串详情"):
            c.badge(NEW,c.primary,1,(1,1))
        detail["unread_mentions"]=0
        c.badge(NEW,c.primary,1,(1,1))
        for key in ('total','total_unread_mentions','total_unread_threads'):
            filtered[key]=42
            with self.assertRaisesRegex(Wrong,"只看未读"):
                c.badge(NEW,c.primary,1,(1,1))
            filtered[key]=0
        self.routes['/users/me/teams/unread?include_collapsed_threads=true'][0]['msg_count']=42
        with self.assertRaisesRegex(Wrong,"折叠讨论串团队汇总"):
            c.badge(NEW,c.primary,1,(1,1))

    def test_deleted_threads_and_read_filter(self):
        c=self.fixture()
        c.rooms={"thread":c.primary}
        root='z'*26
        c.removed_threads={root}
        c.tracked_threads=[]
        path=f"/users/me/teams/{c.team}/threads"
        deleted=dict(id=root,unread_mentions=0,unread_replies=0)
        self.routes['/users/me/teams/unread?include_collapsed_threads=true']=[
            dict(self.summary,thread_count=0,thread_mention_count=0)]
        self.routes[path]={'total_unread_threads':0,'total_unread_mentions':0,'threads':[deleted]}
        self.routes[path+'?unread=true']={'threads':[deleted],'total':0,'total_unread_threads':0,'total_unread_mentions':0}
        with self.assertRaisesRegex(Wrong,"删除根帖"):
            c.badge(NEW,c.primary,1,(1,1))
        self.routes[path]['threads']=[]
        with self.assertRaisesRegex(Wrong,"只看未读"):
            c.badge(NEW,c.primary,1,(1,1))
        self.routes[path+'?unread=true']['threads']=[]
        c.badge(NEW,c.primary,1,(1,1))
        c.threads_with_replies={'r'*26}
        with self.assertRaisesRegex(Wrong,"仍保留回复"):
            c.badge(NEW,c.primary,1,(1,1))

    def test_handoff_retains_every_previously_delivered_message(self):
        c=self.fixture()
        c.probe='p'*26
        c.witnesses=[(str(i)*26,str(i)) for i in range(5)]
        for k,v in c.witnesses:
            c.authors[k]=c.ids[0]
            self.routes['/posts/'+k]=dict(id=k,message=v,user_id=c.ids[0],channel_id=c.probe,delete_at=0)
        c.delivered(NEW)
        self.routes['/posts/'+c.witnesses[0][0]]['message']=''
        with self.assertRaisesRegex(Wrong,"私信内容丢失"):
            c.delivered(NEW)

    def test_global_sync_is_an_independent_client(self):
        c=self.fixture()
        c.rooms={"members":c.primary}
        self.routes['/users/me/channels']=[self.channel]
        member=dict(self.member)
        self.routes['/users/me/channel_members?page=0&per_page=100']=[member]
        c.badge(NEW,c.primary,1,(1,1))
        member['mention_count']=2
        with self.assertRaisesRegex(Wrong,"会话列表"):
            c.badge(NEW,c.primary,1,(1,1))

    def test_plain_posts_do_not_add_urgent_badges(self):
        for target in ("msg","member"):
            c=self.fixture()
            getattr(self,target)["urgent_mention_count"]=1
            with self.assertRaisesRegex(Wrong,"紧急提醒"):
                c.badge(NEW,c.primary,1,(1,1))

    def test_invalid_wire_counts_cannot_cancel_out(self):
        c=self.fixture()
        self.channel["total_msg_count"]=2**63+1
        self.member["msg_count"]=2**63
        with self.assertRaisesRegex(Wrong,"无效的频道计数"):
            c.badge(NEW,c.primary,1,(1,1))

    def test_member_detail_must_agree_with_list(self):
        c=self.fixture()
        detail=self.routes[f"/channels/{c.primary}/members/{c.ids[1]}"]
        for field in ("mention_count","mention_count_root","msg_count","msg_count_root"):
            detail[field]+=1
            with self.assertRaisesRegex(Wrong,"成员详情"):
                c.badge(NEW,c.primary,1,(1,1))
            detail[field]-=1
        c.badge(NEW,c.primary,1,(1,1))

    def test_transition_preserves_existing_channel_message(self):
        c=self.fixture()
        c.probe="dummy"
        c.last_write=60
        c.overlap=(self.keep,"good")
        self.history['order']=[]
        with patch('business.time.monotonic',lambda:60):
            with self.assertRaisesRegex(Wrong,"真实消息丢失"):
                c.alive()

    def test_idle_user_does_not_need_a_refresh_to_prime_recovery(self):
        c=self.fixture()
        c.recovery_deadline=120
        c.rooms["away"]="other"
        c.absent=3
        c.away_retained,c.away_deleted=("k","good"),("d","removed")
        clock=[2.5]
        reads=[]
        def observe(*args):
            reads.append(clock[0])
            if len(reads)==1:
                raise Wrong("first read stale")
        c.observe=observe
        def advance(dt):
            clock[0]+=dt
        with patch('business.time.monotonic',lambda:clock[0]),patch('business.time.sleep',advance):
            with self.assertRaisesRegex(Wrong,'first read stale'):
                c.first_refresh()
        self.assertEqual(reads,[120])

    def test_team_also_counts_untouched_channel(self):
        c=self.fixture()
        with self.assertRaisesRegex(Wrong,"团队"):
            c.badge(NEW,c.primary,1,(1,1),team_counts=(2,2,2,2))
        self.summary.update(msg_count=2,mention_count=2,msg_count_root=2,mention_count_root=2)
        c.badge(NEW,c.primary,1,(1,1),team_counts=(2,2,2,2))

    def test_database_outage_is_unscorable(self):
        from service import Cluster
        cluster=object.__new__(Cluster)
        cluster.pg='example'
        cluster.reader=unittest.mock.Mock()
        cluster.reader.poll.return_value=None
        with patch('service.docker',return_value="no response"):
            for code in (0,503):
                with self.assertRaisesRegex(RuntimeError,"测试数据库离线"):
                    cluster.decode("/",[code,"","",""],None)

    def test_rollback_server_exit_is_detected_before_waiting(self):
        import service
        cluster=service.Cluster(None,None,None)
        cluster.legacy='old'
        cluster.api=unittest.mock.Mock(side_effect=Unavailable('offline'))
        with patch('service.docker',return_value="false") as inspect:
            with self.assertRaisesRegex(Wrong,"回退版本"):
                cluster.ready(service.OLD,lambda:None)
        self.assertEqual(inspect.call_args.args[-1],'old')

    def test_ping_cannot_block_the_serving_node_check(self):
        import service
        from threading import Event
        c=service.Cluster(None,None,None)
        c.reader,c.secondary=object(),object()
        self.assertIs(c.independent().reader,c.secondary)
        busy,release=Event(),Event()
        def ping(*args):
            busy.set()
            if not release.wait(2):
                raise AssertionError("probe did not run during slow ping")
            return {"status":"OK"}
        c.api=ping
        observations=[]
        def sample():
            self.assertTrue(busy.wait(2))
            observations.append(1)
            if len(observations)>1:
                release.set()
                raise Unavailable("serving node offline")
        with self.assertRaisesRegex(Unavailable,"serving node offline"):
            c.ready(NEW,sample)

    def test_idle_request_runs_during_an_active_clients_slow_recheck(self):
        import service
        from threading import Event
        c=self.fixture()
        c.c=service.Cluster(None,None,None)
        c.c.reader,c.c.secondary=object(),object()
        ready,returned=Event(),Event()
        def recovered(*clients):
            ready.set()
            self.assertTrue(returned.wait(2))
        def refresh(stop):
            self.assertTrue(ready.wait(2))
            returned.set()
        c.recovered,c.first_refresh,c.observe=recovered,refresh,lambda *args:None
        c.recovered_and_idle(("active",))

    def test_observer_returns_a_bounded_result_for_slow_http(self):
        import io,json,service
        # Execute the real sidecar loop with a synthetic transport. No sockets.
        pending=unittest.mock.Mock()
        executor=unittest.mock.Mock()
        executor.submit.return_value=pending
        output=io.StringIO()
        batch=[[8075,'GET','/system/ping','',None,'']]
        with patch('sys.stdin',io.StringIO(json.dumps(batch)+'\n')),patch('sys.stdout',output), \
                patch('concurrent.futures.ThreadPoolExecutor',return_value=executor), \
                patch('concurrent.futures.wait',return_value=(set(),{pending})) as wait:
            exec(service.CLIENT,{})
        self.assertEqual(json.loads(output.getvalue()),[[0,'','','']])
        self.assertLess(wait.call_args.kwargs['timeout'],25)
        pending.cancel.assert_called_once()
        executor.shutdown.assert_called_once_with(wait=False,cancel_futures=True)

    def test_observer_watchdog_failure_is_not_a_candidate_failure(self):
        import service
        cluster=object.__new__(service.Cluster)
        cluster.reader=unittest.mock.Mock()
        with patch('service.response_line',side_effect=TimeoutError):
            with self.assertRaisesRegex(RuntimeError,"独立观察进程"):
                cluster.exchange([])

    def test_server_outage_is_not_a_successful_retry(self):
        def offline():
            raise Unavailable('HTTP 503')
        with patch('business.time.sleep',side_effect=AssertionError('must not retry')):
            with self.assertRaises(Unavailable):
                eventually(offline)

    def test_deadline_limits_first_complete_observation(self):
        for start,duration,valid in [(120,0,False),(119.99,.02,False),(119.99,.005,True)]:
            with self.subTest(start=start,duration=duration):
                clock=[start]
                def advance(dt):
                    clock[0]+=dt
                with patch('business.time.monotonic',lambda:clock[0]),patch('business.time.sleep',advance):
                    if valid:
                        eventually(lambda:advance(duration),deadline=120)
                    else:
                        with self.assertRaises(Wrong):
                            eventually(lambda:advance(duration),deadline=120)
        clock=[119.99]
        calls=[]
        def inaccurate():
            calls.append(clock[0])
            if clock[0]<120:
                raise Wrong("late")
        with patch('business.time.monotonic',lambda:clock[0]),patch('business.time.sleep',advance):
            with self.assertRaises(Wrong):
                eventually(inaccurate,deadline=120)
        self.assertEqual(calls,[119.99])

    def test_recovery_requires_clients_to_agree_in_one_sample(self):
        c=self.fixture()
        clock=[0]
        c.recovery_deadline=.4
        visited=[]
        def observe(i):
            visited.append(i)
            if i==int(clock[0]>.1):
                raise Wrong("still wrong")
        c.observe=observe
        with patch('business.time.monotonic',lambda:clock[0]),patch('business.time.sleep',lambda dt:clock.__setitem__(0,clock[0]+dt)):
            with self.assertRaises(Wrong):
                c.recovered((0,),(1,))
        self.assertEqual(visited,[0,1]*(len(visited)//2))
        self.assertGreater(len(visited),2)

    def test_previous_deletions_stay_deleted(self):
        c=self.fixture()
        c.deleted={}
        child="q"*26
        c.parents[child]=self.keep
        c.sent_messages={self.keep:(c.primary,'good'),child:(c.primary,'child body')}
        self.routes['/posts/'+self.keep]={}
        c.remove(NEW,(self.keep,'good'))
        self.assertIn(child,c.deleted[c.primary])
        with self.assertRaisesRegex(Wrong,"被删除"):
            c.visible(NEW,c.primary,1,[],[])

    def test_separate_group_verdicts(self):
        with patch('business.scenario',side_effect=lambda a,b,c,n:{'ok':n!='rolling'}) as call:
            g=business.verify(None,None,None)
        self.assertEqual([k for k,v in g.items() if not v['ok']],['rolling'])
        self.assertEqual(call.call_count,len(business.GROUPS))

    def test_scale_checks_correctness_and_records_posts_reads_diagnostic(self):
        c=self.fixture()
        c.rooms={'scale':c.primary}
        c.scale_keep=(self.keep,'@u1 keep')
        c.scale_ghost=('g'*26,'@u1 ghost')
        c.recovered=lambda *clients:None
        c.badge=lambda *args,**kwargs:None
        c.visible=lambda *args,**kwargs:None
        counts=iter([100,220,100,100+82848])
        c.c=unittest.mock.Mock(posts_reads=lambda:next(counts))
        with patch('business.time.sleep'):
            c.scale()
            self.assertEqual(c.scale_diagnostics['postsReads'],120)
            # High posts scan count is recorded as a diagnostic, not a hidden fail threshold.
            c.scale()
            self.assertEqual(c.scale_diagnostics['postsReads'],82848)
            self.assertEqual(c.scale_diagnostics['seededPosts'],business.SCALE_POSTS)
            self.assertEqual(c.scale_diagnostics['refreshRounds'],business.SCALE_REFRESH_ROUNDS)
        # Functional wrong count during scale refresh MUST still fail.
        c.badge=unittest.mock.Mock(side_effect=Wrong('badge mismatch'))
        c.c=unittest.mock.Mock(posts_reads=lambda:0)
        with patch('business.time.sleep'),self.assertRaisesRegex(Wrong,'badge mismatch'):
            c.scale()
        # Verify diagnostics stay out of groups so replay sameObservations stays deterministic.
        def fake_scenario(exe,src,cache,name,diagnostics=None):
            if diagnostics is not None and name=='scale':
                diagnostics['scale']={'postsReads':82848}
            return {'ok':True}
        diag={}
        with patch('business.scenario',side_effect=fake_scenario):
            groups=business.verify(None,None,None,diag)
        self.assertEqual(groups['scale'],{'ok':True})
        self.assertEqual(diag,{'scale':{'postsReads':82848}})

    def test_rolling_transition_writes_witness_even_on_zero_latency_host(self):
        c=self.fixture()
        c.probe='p'*26
        c.overlap=(self.keep,'good')
        c.witnesses=[]
        c.last_write=0
        seq=[0]
        def fake_send(port,room,text,root='',*,author=0):
            seq[0]+=1
            return ('w'+str(seq[0]).zfill(25),text)
        c.send=fake_send
        c.visible=lambda *args,**kwargs:None
        # Simulate an instantaneous transition on a fast machine with frozen monotonic clock.
        with patch('business.time.monotonic',return_value=0.1),patch('business.time.sleep'):
            for _ in range(3):
                c.transition(lambda:None)
        self.assertEqual(len(c.witnesses),3)

    def test_thread_history_recovery_keeps_surviving_mention_reply(self):
        c=self.fixture()
        c.rooms={'thread':c.primary}
        c.a='@u1'
        root='r'*26
        keep_reply='k'*26
        del_reply='d'*26
        c.parents={root:'',keep_reply:root,del_reply:root}
        c.authors={root:c.ids[0],keep_reply:c.ids[0],del_reply:c.ids[0]}
        c.viewed_replies=set()
        c.deleted={}
        self.msg.update(msg_count=2,mention_count=2,msg_count_root=1,mention_count_root=1)
        self.member.update(msg_count=10,mention_count=2,msg_count_root=10,mention_count_root=1)
        self.routes[f"/channels/{c.primary}/members/{c.ids[1]}"]=dict(self.member)
        self.summary.update(msg_count=2,mention_count=2,msg_count_root=1,mention_count_root=1)
        self.routes['/users/me/teams/unread?include_collapsed_threads=true']=[
            dict(self.summary,thread_count=1,thread_mention_count=0)]
        self.routes[f'/users/me/teams/{c.team}/threads']={
            'total_unread_threads':1,'total_unread_mentions':0,'threads':[{'id':root,'unread_replies':1,'unread_mentions':0}]}
        with self.assertRaisesRegex(Wrong,'折叠讨论串点名不符'):
            c.observe(c.primary,(2,2),[(root,'@u1 root'),(keep_reply,'@u1 keep')],[(del_reply,'@u1 gone')],1,(1,1))

    def test_runtime_platform_and_deterministic_tar(self):
        import hashlib,os,tempfile
        sys.path.insert(0,str(HERE))
        try:
            import runtime
        finally:
            sys.path.pop(0)
        with patch('runtime.sys.platform','linux'),patch('runtime.platform.machine',return_value='x86_64'):
            self.assertEqual(runtime.host_platform(),('linux','amd64'))
        with patch('runtime.sys.platform','darwin'),patch('runtime.platform.machine',return_value='arm64'):
            self.assertEqual(runtime.host_platform(),('darwin','arm64'))
        with tempfile.TemporaryDirectory() as td:
            base=Path(td)
            (base/'host/bin').mkdir(parents=True)
            (base/'mods').mkdir(parents=True)
            f1=base/'host/bin/go'
            f2=base/'mods/a.txt'
            f1.write_text('#!/bin/sh\n');f1.chmod(0o755)
            f2.write_text('mod')
            t1,t2=base/'1.tar',base/'2.tar'
            runtime.deterministic_tar(base,('host','mods'),t1)
            os.utime(f1,(1000,1000));os.utime(f2,(2000,2000))
            runtime.deterministic_tar(base,('host','mods'),t2)
            self.assertEqual(hashlib.sha256(t1.read_bytes()).hexdigest(),
                             hashlib.sha256(t2.read_bytes()).hexdigest())
            self.assertEqual(runtime.mods_index_sha(base/'mods'),runtime.mods_index_sha(base/'mods'))
            empty_cache=base/'empty-cache'
            empty_cache.mkdir()
            with patch('runtime.run'),patch('runtime.container_arch',return_value='arm64'):
                with self.assertRaisesRegex(ValueError,'目标架构'):
                    runtime.prepare_runtime(empty_cache,base/'unused.tgz',target_arch='amd64')


if __name__=='__main__':unittest.main()
