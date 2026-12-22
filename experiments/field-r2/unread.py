from pack import *
from difflib import unified_diff
from concurrent.futures import ThreadPoolExecutor
PKG='internal/conversation_msg'
DRAW=PKG+'/read_drawing.go'
def port(k):
    compact=k=='IM-B'
    return go((HERE/'port.txt').read_text().replace('// EXTRA','' if compact else '"github.com/openimsdk/openim-sdk-core/v3/pkg/ccontext"').replace('// CONSTRUCTOR','c:=&Conversation{loginUserID:uid,db:d,recvCH:q,maxSeqRecorder:NewMaxSeqRecorder()}' if compact else '''ctx=ccontext.WithInfo(ctx,&ccontext.GlobalConfig{UserID:uid})
    c:=NewConversation(ctx,nil,d,q,nil,nil,nil,nil,nil,nil)'''))
def checksource():
    src=(V1/'im-check.go.txt').read_text()
    src=src.replace('"context"', '"context"\n "database/sql"\n "path/filepath"')
    src=src.replace('package conversation_msg','package conversation_msg_test').replace('"github.com/openimsdk/openim-sdk-core/v3/pkg/common"', '''"github.com/openimsdk/openim-sdk-core/v3/pkg/utils"
    api "github.com/openimsdk/openim-sdk-core/v3/internal/conversation_msg"''')
    src=src.replace('c    *Conversation','c    *api.LocalSync')
    src=src[:src.index('r.c = &Conversation')]+'''r.c=api.StartLocalSync(r.ctx,self,d,r.s)
'''+src[src.index('}\nfunc (r *rig) reload'):]
    src=src.replace('r.c.maxSeqRecorder.Set(','r.c.Confirm(')
    src=src[:src.index('err := r.c.doNotification')]+'''return r.c.Accept(r.ctx,msg)
'''+src[src.index('}\nfunc (r *rig) observe'):]
    src=src[:src.index('var final []*m.LocalConversation')]+'''for _,payload:=range r.s.changed{
    var emitted []*m.LocalConversation
    r.must(json.Unmarshal([]byte(payload),&emitted))
    if len(emitted)!=1||emitted[0].ConversationID!=r.x||emitted[0].UnreadCount!=want{t.Fatalf("%s stale callback",phase)}
    var msg sdk_struct.MsgStruct
    r.must(json.Unmarshal([]byte(emitted[0].LatestMsg),&msg))
    if msg.IsRead!=lastRead||msg.Seq!=hi||msg.ClientMsgID!=latest.ClientMsgID||msg.SendTime!=latest.SendTime{t.Errorf("%s invalid UI preview",phase)}
 }
'''+src[src.index('}\nfunc (r *rig) reset'):]
    src=src.replace('if latest.IsRead != lastRead', '''if a[0].LatestMsg!=by[r.x].LatestMsg{t.Errorf("%s inconsistent detail",phase)}
    if latest.IsRead != lastRead''')
    src=src.replace('_ = r.notify(n, n)','r.must(r.notify(n, n))')
    src=src[:src.index('for _, reason := range')] + (HERE/'failure.go.txt').read_text()
    src=src.replace('r.open()\n\tt.Cleanup',"""switch kind {case constant.GroupChatType:r.x=fmt.Sprintf("g_X_%d",k)
    case constant.SuperGroupChatType:r.x=fmt.Sprintf("sg_X_%d",k)}
    r.open()
    t.Cleanup""")
    assert 'sg_X_' in src
    return go(src)
def prepare(k):
    data=base(k)
    data[PKG+'/integration_port.go']=port(k)
    doc='docs/业务约定.md'
    data[doc]=data[doc].replace('同步的消息列表为空'.encode(),'单聊中同步的消息列表为空'.encode())
    data[doc]+=('''
### 既有接入边界
离线宿主从 StartLocalSync 启动，调用 Confirm 提供会话当前已确认上界，调用 Accept 同步投递已有通知。上界以宿主最后一次确认值为准，可以低于库内最新序号。0 代表未知，本地历史记录不能代替确认。保持宿主方法、原有查询及消息监听接口，允许随内部重构适配接入代码。
- 单聊通知携带本批确认的连续序号和读到的位置，正常消息逐条计数。目标和列表内的每条消息都须存在。成功时消息详情与会话数值一致。所有已发出的会话回调均须反映最新一条消息的真实已读状态，不可先展示旧值。只推送受影响的会话。合法重投成功且不重复通知。
- 缺任一条、上界未知、空列表或消息表写入失败时，不能留下部分修改。应答错误，保持消息明细、会话和角标原值，不发成功通知，排除故障后能重试。群和超级群允许空列表，延续清零语义，不改变最后一条消息的已读标记。
''').encode()
    pack(k,data)
    return data
def make_solution(d,k,alt=False):
    f=d/DRAW
    subprocess.run(['git','apply',V1/('im-'+k[-1]+'.diff')],cwd=d,check=True)
    s=f.read_text()
    s=s.replace('target, err := c.db.GetMessageBySeq(ctx, id, hasReadSeq)','''for _,seq:=range seqs{
        if _,e:=c.db.GetMessageBySeq(ctx,id,seq);e!=nil{return e}
      }
      target, err := c.db.GetMessageBySeq(ctx, id, hasReadSeq)''')
    if alt:
        s=s.replace('if _, err := c.db.MarkConversationMessageAsReadBySeqs(ctx, id, seqs); err != nil {','''var ids []string
        for _,seq:=range seqs{item,e:=c.db.GetMessageBySeq(ctx,id,seq);if e!=nil{return e};ids=append(ids,item.ClientMsgID)}
        if written, e := c.db.MarkConversationMessageAsReadDB(ctx, id, ids); e != nil || written!=int64(len(ids)) { return errs.New("message write failed").Wrap() };if err!=nil {''')
    j=s.index('func (c *Conversation) doUnreadCount')
    a=s.index('_ = common.TriggerCmdUpdateConversation',j)
    b=s.index('\n',a)
    s=s[:a]+'''if err:=c.db.UpdateColumnsConversation(ctx,id,map[string]interface{}{"latest_msg":conversation.LatestMsg});err!=nil{return err}'''+s[b:]
    put(f,go(s))
def run(k):
    data=prepare(k)
    paths=Path(tempfile.mkdtemp(dir=LAB,prefix=k+'-'))
    unpack(data,paths)
    put(paths/PKG/'offline_check_test.go',checksource())
    def test(key,round=0):
        proc=subprocess.run(['go','test','-json','-mod=vendor','-trimpath','-count=1','-timeout=70s','-run','^TestOffline$','./'+PKG],cwd=paths,env={**env(),'ROUND':str(round)},text=True,capture_output=True,timeout=230)
        lines=[json.loads(l) for l in proc.stdout.splitlines() if l.startswith('{')]
        result={e['Test'].split('/',1)[1]:e['Action'] for e in lines if e.get('Test','').startswith('TestOffline/') and e['Action'] in ('pass','fail','skip')}
        bad=[n for n,v in result.items() if v!='pass']
        print(k,key,len(result),bad,flush=True)
        if not result or (key.startswith('good') and bad):
            print(proc.stderr[:350],proc.stdout[-940:],flush=True)
        return result
    f=paths/DRAW
    results={'old':test('old')}
    for name in ['good','good-alternate']:
        put(f,data[DRAW]);make_solution(paths,k,name!='good')
        results[name]=test(name)
        if name=='good':
            solved=f.read_bytes()
            put(OUT/(k+'.diff'),''.join(unified_diff(data[DRAW].decode().splitlines(True),solved.decode().splitlines(True),'a/'+DRAW,'b/'+DRAW)))
    s=solved.decode()
    v=s.index('if high == 0');u=s.index('if _, err := c.db.MarkConversationMessageAsReadBySeqs',v);z=s.index('left :=',u)
    put(f,s[:v]+s[u:z]+s[v:u]+s[z:]);results['partial-write']=test('partial-write')
    put(f,s.replace("left := max", "var stored sdk_struct.MsgStruct; _=json.Unmarshal([]byte(conversation.LatestMsg),&stored);high=stored.Seq;left := max"))
    results['local-high']=test('local-high')
    put(f,s.replace('id, hasReadSeq)', 'id, seqs[len(seqs)-1])',1))
    results['list-only']=test('list-only')
    put(f,solved);results['good-second-seed']=test('good-second-seed',3)
    save(OUT/'controls'/(k+'.json'),results)
    assert results['local-high']['confirmed']=='fail' and results['list-only']['target-only']=='fail'
    assert all(len(r)==14 for r in results.values())
    assert all(all(x=='pass' for x in r.values()) for n,r in results.items() if n.startswith('good'))
    assert results['partial-write']['unknown']=='fail' and 'fail' in results['old'].values()
if __name__=='__main__':
    put(OUT/'im-check.go.txt',checksource())
    with ThreadPoolExecutor(max_workers=2) as pool:list(pool.map(run,['IM-B','IM-D']))
