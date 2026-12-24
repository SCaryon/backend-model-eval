"""Local-only oracle for our own synthetic builds. Do not run untrusted submissions on the host."""
import os,subprocess,select,json,tempfile,itertools,shutil,time,sys,hashlib
from contextlib import ExitStack
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from make import OUT,LAB,HERE,PROJECTS,put,files,compile_go,prepare,change,env
from collections import Counter
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"bench"))
from wire import same_json
class Mismatch(Exception):pass
def eq(actual,want,label):
    if not same_json(actual,want):raise Mismatch(f'{label}  expected {want!r}  got {actual!r}'[:400])
class Node:
    def __init__(self,stack,bins,base,role,tag,stats):
        self.proc=None
        self.home=base/role
        self.home.mkdir()
        self.role,self.bins,self.stats=role,bins,stats
        stack.callback(self.close)
        self.restart(tag)
    def close(self):
        if not self.proc:return
        if self.proc.poll() is None:self.proc.kill()
        self.proc.wait(timeout=5)
        for f in [self.proc.stdin,self.proc.stdout,self.proc.stderr]:f.close()
        self.proc=None
    def restart(self,tag=None):
        if self.proc:
            self.stats['restarts']+=1
            self.close()
        if tag:self.tag=tag
        self.proc=subprocess.Popen([self.bins/(self.role+'-'+self.tag),'local.json'],cwd=self.home,env={'LANG':'C'},stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    def __call__(self,op,expected='ok',**fields):
        req={'op':op,**fields}
        p=self.proc
        p.stdin.write(json.dumps(req).encode()+b'\n');p.stdin.flush()
        if not select.select([p.stdout],[],[],6)[0]:raise TimeoutError((self.role,op))
        line=p.stdout.readline()
        if not line:raise RuntimeError((self.role,op,p.stderr.read(512)))
        self.stats['requests']+=1
        out=json.loads(line)
        eq(out.get('code'),expected,self.role+'.'+op)
        return out
def run(work,case,versions,seed):
    with tempfile.TemporaryDirectory(dir=work) as tmp,ExitStack() as stack:
        st=Counter()
        nodes={r:Node(stack,work/'bin',Path(tmp),r,v,st) for r,v in versions.items()}
        log=[]
        try:
            case(nodes,seed,log)
            result='pass'
        except Mismatch as e:
            result='reject';log.append(str(e))
        return {'case':case.__name__,'build':versions,'seed':seed,'verdict':result,'checks':log,**st}
def page(user,a,t,*entries):
    return dict(code='ok',page=dict(user=user,after=a,through=t,entries=list(entries)))
def entry(i,k,v=None):
    return dict(rev=i,key=k,**({'gone':True} if v is None else {'value':v}))
def select_keys(g,ks):return {k:g.get(k) for k in ks}
def expect_page(g,p):
    x=g.get('page',{})
    y=p['page']
    eq(select_keys(x,('user','after','through')),select_keys(y,('user','after','through')),'window')
    es=x.get('entries')
    eq(isinstance(es,list),True,'entries array')
    eq(len(es),len(y['entries']),'page length')
    for got,exp in zip(es,y['entries']):
        eq(select_keys(got,exp),exp,'ordered change')
        eq(got.get('gone',False),exp.get('gone',False),'delete')
def query(c,u,n,after,through):
    q=c('next',user=u,limit=n).get('query',{})
    e=dict(op='feed',user=u,limit=n,after=after,through=through)
    eq(select_keys(q,e),e,'next page')
    return q
def directory_contract(m,i,log):
    d=m['directory'];u='red'+str(i);a='K'+str(i)
    d('put',user=u,key=a,value='v1')
    d('put',user='blue',key=a,value='isolated')
    d('remove',user=u,key=a)
    d('put',user=u,key=a,value='v2')
    p=d('feed',user=u,after=0,through=0,limit=2)
    expect_page(p,page(u,0,3,entry(1,a,'v1'),entry(2,a)))
    d('put',user=u,key='next',value='m')
    d.restart()
    expect_page(d('feed',user=u,after=2,through=3,limit=2),page(u,2,3,entry(3,a,'v2')))
    expect_page(d('feed',user=u,after=3,through=0,limit=2),page(u,3,4,entry(4,'next','m')))
    expect_page(d('feed',user=u,after=4,through=0,limit=1),page(u,4,4))
    expect_page(d('feed',user='blue',after=0,through=0,limit=1),page('blue',0,1,entry(1,a,'isolated')))
    log.append('按账号有序返回删除与重建，固定上界，续页不重下全量')
def device_contract(m,i,log):
    c=m['device'];u='u'+str(i)
    c('restore',user=u,items={'old':'old'})
    one=page(u,0,3,entry(1,'a','before'))
    two=page(u,1,3,entry(2,'a'))
    three=page(u,2,3,entry(3,'a','after'))
    query(c,u,1,0,0)
    c('accept','invalid',user=u,reply=two)
    c('accept','invalid',user='other',reply=one)
    c('accept',user=u,reply=one);c.restart()
    c('accept','invalid',user=u,reply=page(u,1,4,entry(2,'a')))
    c('accept','unsupported',user=u,reply={'code':'unsupported'})
    query(c,u,1,1,3)
    eq(c('show',user=u).get('items'),{'a':'before'},'old data')
    c('accept',user=u,reply=two)
    eq(c('show',user=u).get('items'),{},'deleted')
    c('accept',user=u,reply=three);c.restart()
    for p in (two,one,three):c('accept',user=u,reply=p)
    eq(c('show',user=u).get('items'),{'a':'after'},'no resurrection')
    query(c,u,4,3,0)
    c('restore',user=u,items={'old':'legacy'})
    query(c,u,1,0,0)
    log.append('错账号、缺页、跨轮混用拒绝，重启与重放后进度一致')
def sync_mix(m,i,log):
    d,c=m['directory'],m['device'];u='acct'+str(i)
    dv,cv=d.tag,c.tag
    d.restart('old');c.restart('old')
    d('put',user=u,key='old',value='hi')
    c('restore',user=u,items=d('dump',user=u)['items'])
    d.restart(dv);c.restart(cv)
    eq(c('show',user=u).get('items'),{'old':'hi'},'upgraded data')
    d('remove',user=u,key='old');d('put',user=u,key='live',value='v1')
    c('restore',user=u,items=d('dump',user=u)['items'])
    eq(c('show',user=u).get('items'),{'live':'v1'},'legacy')
    log.append('原文件与全量路径可用')
    if cv=='old':c('next','unsupported',user=u,limit=1)
    else:query(c,u,1,0,0)
    reply=d('feed','unsupported' if dv=='old' else 'ok',user=u,after=0,through=0,limit=1)
    if cv=='old' or dv=='old':
        c('accept','unsupported',user=u,reply=reply)
        eq(c('show',user=u).get('items'),{'live':'v1'},'protected')
        log.append('增量未启用，原有联系人不变')
        if cv=='old':c.restart('ref')
        if dv=='old':d.restart('ref')
    size=i+1
    for k in range(7):d('put',user=u,key=str(k),value='p'+str(k))
    d('put',user='b',key='live',value='blue')
    for a in range(0,10,size):
        q=query(c,u,size,a,10 if a else 0)
        r=d(**q)
        if a==0:
            d('remove',user=u,key='live')
            d('put',user=u,key='live',value='v2')
            d('remove',user=u,key='6')
        c('accept',user=u,reply=r)
        if a==0:
            c.restart()
            c('accept',user=u,reply=r)
            c('accept',user='b',reply=d(**query(c,'b',2,0,0)))
    expected={'live':'v1',**{str(k):'p'+str(k) for k in range(7)}}
    eq(c('show',user=u).get('items'),expected,'first snapshot')
    r=d(**query(c,u,10,10,0))
    expect_page(r,page(u,10,13,entry(11,'live'),entry(12,'live','v2'),entry(13,'6')))
    c('accept',user=u,reply=r);c.restart()
    expected.pop('6');expected['live']='v2'
    eq(c('show',user='b').get('items'),{'live':'blue'},'other user')
    eq(c('show',user=u).get('items'),expected,'after catchup')
    eq(d('dump',user=u).get('items'),expected,'directory after catchup')
    log.append('两轮 10+3 条变更追平，两账号隔离，断点重开')
def diff(a,b):
    assert all(0<=v<=a.get(k,0) for k,v in b.items())
    return {k:v-b.get(k,0) for k,v in a.items() if v>b.get(k,0)}
def plus(a,b):return dict(Counter(a)+Counter(b))
def show(node,key,held,shipped,released,parcels=None):
    v=node('get',id=key)
    for f,w in [('held',held),('shipped',shipped),('released',released)]:eq(v.get(f),w,node.role+' '+f)
    if node.role=='orders':
        phase=('partial' if shipped or released else 'open') if held else 'mixed' if shipped and released else 'done' if shipped else 'void'
        eq(v.get('phase'),phase,'order phase')
    if node.role=='dispatch':eq(v.get('parcels'),parcels or {},'physical parcels')
def balance(s,want):eq(s('balance').get('items'),want,'available to next order')
def ev(k,op,items):return {'key':k,'kind':op,'items':items}
def norm(e):return select_keys(e,['key','kind','items'])
def pending(d,key,to,*expected):
    lst=d('pending',id=key,target=to).get('events')
    eq(isinstance(lst,list),True,'outbox')
    eq(sorted([norm(e) for e in lst],key=lambda e:e['key']),sorted(expected,key=lambda e:e['key']),'unacknowledged '+to)
V={k:2 for k in PROJECTS['split']}
def replay_contract(node,i,log):
    # Keep enough of both products in reserve. A rejection because there is
    # nothing left to ship would hide a missing check of the operation key.
    stock=node.role=='stock'
    dispatch=node.role=='dispatch'
    order='retry'+str(i)
    lines={'A':4,'B':2}
    if stock:node('restock',items=lines)
    newer={**V,PROJECTS['split'][i-1]:3}
    node('split','unsupported',id=order,versions=newer,items=lines)
    node.restart()
    node('get','missing',id=order)
    if stock:balance(node,lines)
    node('split',id=order,versions=V,items=lines)
    node('split','conflict',id=order,versions=V,items={'A':1})
    shipped={'A':1}
    ticket=ev('p','ship',shipped)
    def send(event,expected='ok'):
        if dispatch:
            args={} if event['kind']=='stop' else {'items':event['items']}
            reply=node(event['kind'],expected,id=order,key=event['key'],**args)
            if expected=='ok':eq(norm(reply.get('event',{})),event,'original receipt')
        else:
            node('apply',expected,id=order,event=event)
    def unchanged():
        show(node,order,diff(lines,shipped),shipped,{},dict(p=shipped))
        if stock:balance(node,{})
        if dispatch:
            for target in ('orders','stock'):pending(node,order,target,ticket)
    send(ticket)
    node.restart()
    for altered in (ev('p','ship',{'A':2}),ev('p','ship',{'B':1}),ev('p','stop',diff(lines,shipped))):
        send(altered,'conflict')
        unchanged()
    node.restart()
    send(ticket)
    unchanged()
    log.append('操作号复用时校验数量、商品和动作，重启后保留原回执与余额')

def receiver_contract(m,i,log):
    node=next(iter(m.values()));stock=node.role=='stock';k='K'+str(i)
    amounts={'coffee':5+i,'tea':1}
    cargo={'coffee':2}
    left=diff(amounts,cargo)
    if stock:node('restock',items=amounts)
    node('split',versions=V,id=k,items=amounts)
    node('split',versions=V,id=k,items=amounts)
    node('split','conflict',versions=V,id=k,items={'tea':1})
    node('finish','conflict',id=k)
    node('apply','conflict',id=k,event=ev('huge','ship',{'tea':9}))
    if stock:balance(node,{})
    cancel=ev('b','stop',left)
    node('apply',id=k,event=cancel);node.restart()
    node('apply',id=k,event=cancel)
    node('apply','conflict',id=k,event=ev('b','ship',cargo))
    show(node,k,cargo,{},left)
    if stock:balance(node,left)
    node('apply',id=k,event=ev('a','ship',cargo))
    show(node,k,{},cargo,left)
    if stock:
        node('open','conflict',id='more',items=amounts)
        node('open',id='next',items=left);balance(node,{})
    log.append('独立对端先取消后发货，丢回执后重投，拒绝操作号冲突')
    replay_contract(node,i,log)
def dispatch_contract(m,i,log):
    d=m['dispatch'];key='job'+str(i)
    amounts={'A':4+i};x=ev('x','ship',{'A':2});y=ev('y','stop',{'A':2+i})
    d('split',id=key,items=amounts,versions=V)
    d('ship','conflict',id=key,key='z',items={'A':50})
    eq(norm(d('ship',id=key,key='x',items={'A':2}).get('event',{})),x,'dispatch x')
    d.restart()
    eq(norm(d('stop',id=key,key='y').get('event',{})),y,'dispatch y')
    for event in (x,y):
        r=d(event['kind'],id=key,key=event['key'],**({'items':event['items']} if event==x else {}))
        eq(norm(r.get('event',{})),event,'lost ack')
    d('ship','conflict',id=key,key='x',items={'A':1})
    d('ship','conflict',id=key,key='z',items={'A':1})
    for _ in range(2):d('ack',id=key,key='y',target='orders')
    d.restart()
    pending(d,key,'stock',x,y);pending(d,key,'orders',x)
    show(d,key,{},x['items'],y['items'],{'x':x['items']})
    log.append('发货先到，取消余量；重启后两份待确认记录独立')
    replay_contract(d,i,log)

def split_mix(m,i,log):
    o,s,d=(m[x] for x in PROJECTS['split'])
    versions={k:z.tag for k,z in m.items()}
    for node in m.values():node.restart('old')
    whole={'brown':2}
    total={'A':6+i,'B':2}
    s('restock',items=plus(whole,total))
    for k,n in m.items():
        n('open',id='inflight',items=whole)
        n.restart(versions[k])
    caps={k:n('caps').get('version') for k,n in m.items()}
    eq(caps,{k:1 if v=='old' else 2 for k,v in versions.items()},'caps')
    for n in m.values():
        n('finish',id='inflight')
        show(n,'inflight',{},whole,{},dict(full=whole))
        n('open',id='legacy',items=total);n('void',id='legacy');n('void',id='legacy')
        show(n,'legacy',{},{},total)
    balance(s,total)
    log.append('升级前在途旧单发货，混部整单撤销，库存正常')
    order='O'+str(i)
    if caps!=V:
        for n in m.values():
            n('split','unsupported',id=order,versions=caps,items=total)
            n.restart()
            n('get','missing',id=order)
        balance(s,total)
        log.append('拒绝拆单，无订单、库存占用或包裹')
        for n in m.values():
            if n.tag=='old':n.restart('ref')
        caps={k:n('caps')['version'] for k,n in m.items()}
    for n in m.values():
        n('split',id=order,versions=caps,items=total)
        n('split',id=order,versions=caps,items=total)
        n('void','conflict',id=order)
        show(n,order,total,{},{})
    balance(s,{})
    one={'A':2,'B':1}
    two={'A':1}
    sent=plus(one,two);rem=diff(total,sent)
    x=ev('p','ship',one);y=ev('q','ship',two);c=ev('r','stop',rem)
    for e in (x,y,c):
        args={'id':order,'key':e['key']}
        if e!=c:args.update(items=e['items'])
        got=d(e['kind'],**args)
        eq(norm(got.get('event',{})),e,'shipment ticket')
        d.restart()
        eq(norm(d(e['kind'],**args).get('event',{})),e,'replayed ticket')
    show(d,order,{},sent,rem,{'p':one,'q':two})
    d('ship','conflict',id=order,key='t',items={'B':1})
    for n,sequence in [(o,([x,c,y],[c,x,y],[y,x,c])[i%3]),(s,([c,y,x],[x,y,c],[y,c,x])[i%3])]:
        pending(d,order,n.role,x,y,c)
        got,back={},{}
        for j,e in enumerate(sequence):
            # Deliver the real payload from the producer, not the oracle's expected copy.
            raw=next(v for v in d('pending',id=order,target=n.role)['events'] if v['key']==e['key'])
            n('apply',id=order,event=raw)
            if j==0:n.restart()
            n('apply',id=order,event=raw)
            if e==c:back=e['items']
            else:got=plus(got,e['items'])
            show(n,order,diff(diff(total,got),back),got,back)
            if n==s:balance(s,back)
            d('ack',id=order,target=n.role,key=e['key'])
            pending(d,order,n.role,*sequence[j+1:])
        n.restart();show(n,order,{},sent,rem)
    log.append('两箱先发，再取消余量。两端分别乱序投递，丢回执与重启后对账')
    # The same key on another order now designates cancellation, winning the race.
    other='second'
    s('open','conflict',id='oversold',items=total)
    for n in m.values():n('split',id=other,versions=V,items=rem)
    balance(s,{})
    revoked=d('stop',id=other,key='p')['event']
    d('ship','conflict',id=other,key='q',items={'A':1})
    for n in [o,s]:n('apply',id=other,event=revoked)
    for n in m.values():show(n,other,{},{},rem)
    balance(s,rem)
    log.append('释放量恰好能开第二单，取消先到后不能再发货，同号包裹不串单')

FAULTS={
 'sync':{
  'full-fetch':{'directory':('log[q.After:min(top, q.After+q.Limit)]','log[:top]')},
  'moving-cutoff':{'directory':('top := q.Through','top := 0')},
  'lost-progress':{'device':('s.Progress[q.User] = pos','delete(s.Progress,q.User)')},
  'ignore-delete':{'device':('delete(items, e.Key)','continue')},
  'cross-user':{'device':(' || p.User != q.User','')},
  'private-protocol':{'directory':('"feed":','"readChanges":'),'device':('"op": "feed"','"op": "readChanges"')}},
 'split':{
  'accept-old':{'orders':('q.Versions[role] != 2','q.Versions[role] < 0')},
  'accept-future':{'orders':('q.Versions[role] != 2','q.Versions[role] < 2')},
  'ignore-replay-items':{role:('old.Kind == ev.Kind && maps.Equal(old.Items, ev.Items)','old.Kind == ev.Kind') for role in ('orders','stock')},
  'change-replay-kind':{'dispatch':('old.Kind == q.Op &&','old.Kind != q.Op ||')},
  'order-stuck':{'orders':('r.record(ev)','_ = ev')},
  'missing-parcel':{'dispatch':('parcels[k] = v.Items','_ = k')},
  'stock-no-release':{'stock':('s.credit(ev.Items)','_ = ev.Items')},
  'double-release':{'stock':('s.credit(ev.Items)','s.credit(ev.Items);s.credit(ev.Items)')},
  'one-ack-for-both':{'dispatch':('r.Delivered[q.Target][q.Key] = true','r.Delivered[q.Target][q.Key] = true;r.Delivered["stock"]=r.Delivered[q.Target]')},
  'order-key-collision':{'orders':('old.Kind == ev.Kind && maps.Equal(old.Items, ev.Items)','true || old.Kind == ev.Kind && maps.Equal(old.Items, ev.Items)')},
  'lost-events':{'dispatch':('if !r.Delivered[q.Target][key]','if false && !r.Delivered[q.Target][key]')}}}
def mutant(work,area,label,rules):
    for role,(was,now) in rules.items():
        dst=work/'mutants'/label/role
        shutil.copytree(work/area/'ref'/role,dst)
        f=dst/'internal/service'/(role+'.go')
        put(f,change(f.read_text(),was,now))
        compile_go(dst,work/'bin'/(role+'-'+label))
def acceptance(work):
    with ThreadPoolExecutor(max_workers=4) as pool:
        builds=[pool.submit(mutant,work,a,k,v) for a,f in FAULTS.items() for k,v in f.items()]
        for b in builds:b.result()
    verdict={}
    for area,roles in PROJECTS.items():
        matrix=sync_mix if area=='sync' else split_mix
        solo={'device':device_contract,'directory':directory_contract,'dispatch':dispatch_contract,'stock':receiver_contract,'orders':receiver_contract}
        jobs=[]
        def issue(k,case,tags,seed):jobs.append((k,case,tags,seed))
        for i in range(1,4):
            for role in roles:
                for v in ['old','ref','alt']:issue('independent',solo[role],{role:v},i)
            for flags in itertools.product(['old','ref'],repeat=len(roles)):
                issue('matrix',matrix,dict(zip(roles,flags)),i)
            issue('alternate',matrix,{r:'alt' for r in roles},i)
            issue('different-implementations',matrix,{r:'alt' if (j+i)%2 else 'ref' for j,r in enumerate(roles)},i)
        for name,rules in FAULTS[area].items():
            if name in ('order-stuck','missing-parcel','stock-no-release','lost-progress','full-fetch'):
                issue(name,matrix,{r:(name if r in rules else 'ref') for r in roles},1)
            if name=='accept-old':issue(name,matrix,{'orders':name,'stock':'old','dispatch':'ref'},1)
            else:
                for role in rules:issue(name,solo[role],{role:name},1)
        with ThreadPoolExecutor(max_workers=4) as pool:
            done=[(label,pool.submit(run,work,case,tags,i)) for label,case,tags,i in jobs]
            rows=[dict(group=k,**f.result()) for k,f in done]
        verdict[area]=rows
        print(area,len(rows),Counter(x['verdict'] for x in rows),flush=True)
    put(OUT/'observations.json',json.dumps(verdict,ensure_ascii=False,indent=2)+'\n')
    faults=[]
    for area,rows in verdict.items():
        for row in rows:
            bad=(row['group']=='independent' and 'old' in row['build'].values()) or row['group'] in FAULTS[area]
            if (row['verdict']=='reject')!=bad:faults.append(row)
    if faults:raise ValueError((len(faults),faults[:3]))
if __name__=='__main__':
    work=Path(tempfile.mkdtemp(dir=LAB,prefix='trial-'))
    print(work,flush=True)
    prepare(work)
    acceptance(work)

