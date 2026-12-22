"""Materialize standalone, versioned offline services. The starters never include variants or judges."""
from pathlib import Path
import subprocess,tempfile,shutil,os,hashlib,json,zipfile,difflib
from concurrent.futures import ThreadPoolExecutor
HERE=Path(__file__).resolve().parent
OUT=HERE.parents[1]/'output/跨项目选题'
LAB=Path(os.environ['TRIAL'])
PROJECTS={'sync':['directory','device'],'split':['orders','stock','dispatch']}
def get(f):return (HERE/f).read_text()
def put(f,b):
    f.parent.mkdir(parents=True,exist_ok=True)
    f.write_bytes(b if isinstance(b,bytes) else b.encode())
def change(s,x,y):
    assert s.count(x)==1,(x,s.count(x))
    return s.replace(x,y)
def directory(role,new,alt):
    s=get('sync/'+role+'.go.txt')
    test=get('sync/old_test.go.txt')
    server=role=='directory'
    for a,b in zip(['WRITE','PAYLOAD','READ'],['put','Key:"A",Value:"June"','dump'] if server else ['restore','Items:map[string]string{"A":"June"}','show']):test=test.replace(a,b)
    if not new:return s,test
    api=get('sync/'+role+'.v2.txt')
    if server:
        s=change(s,'Op,User,Key,Value string','Op,User,Key,Value string;After,Through,Limit int')
        s=change(s,'case "dump":','case "feed":return s.feed(q)\n case "dump":')
        if alt:
            api=change(api,'entries:=append([]Change{},log[q.After:min(top,q.After+q.Limit)]...)','entries:=[]Change{};for _,e:=range log{if e.Rev>top||len(entries)==q.Limit{break};if e.Rev>q.After{entries=append(entries,e)}}')
    else:
        s=change(s,'Op, User string','Op,User string;Reply Response; Limit int')
        s=change(s,'type State struct{','type State struct{Progress map[string]Position\n')
        s=change(s,'case "restore":','case "next","accept":return s.sync(q)\n case "restore":delete(s.Progress,q.User)')
        if alt:
            api=change(api,'type Position struct{After,Through int}','type Position struct{After,Through int; History []Entry}')
            api=change(api,'items:=s.Books[q.User]\n if pos.After==0{items=map[string]string{}}\n for _,e:=range p.Entries{','pos.History=append(pos.History,p.Entries...);items:=map[string]string{};for _,e:=range pos.History{')
    return s+'\n'+api,test
def commerce(role,new,alt):
    s=get('split/base.go.txt')
    test=get('split/old_test.go.txt')
    stock,orders,dispatch=role=='stock',role=='orders',role=='dispatch'
    extra=''
    if stock:
        s=change(s,'type State struct{','type State struct{Available Units\n')
        s=change(s,'return State{ROLE','return State{Available:Units{},ROLE')
        s=change(s,'case "caps":','''case "restock":s.credit(q.Items);return fail("ok")
 case "balance":return Response{"code":"ok","items":maps.Clone(s.Available)}
 case "caps":''')
        s=change(s,'s.ROLE[q.ID]=','if !s.reserve(q.Items){return fail("conflict")};s.ROLE[q.ID]=')
        s=change(s,'r.Status=goal','if goal=="closed"&&r.Status=="ready"{s.credit(r.Lines)};r.Status=goal')
        s+='''
func(s State)credit(items Units){for k,n:=range items{s.Available[k]+=n}}
func(s State)reserve(items Units)bool{
 for k,n:=range items{if n<1||n>s.Available[k]{return false}}
 for k,n:=range items{s.Available[k]-=n;if s.Available[k]==0{delete(s.Available,k)}}
 return true
}
'''
        test=change(test,'s:=New()','s:=New();s.Handle(Request{Op:"restock",Items:Units{"S":15}})')
    if orders:
        extra='result["phase"]=map[string]string{"ready":"open","done":"done","closed":"void"}[r.Status]'
    if dispatch:
        extra='parcels:=map[string]Units{};if r.Status=="done"{parcels["full"]=b};result["parcels"]=parcels'
    s=s.replace('LEGACY_VIEW',extra)
    if new:
        s=change(s,'"version":1','"version":2')
        s=change(s,'Op,ID string','Op,ID string;Versions map[string]int;'+('Key,Target string' if dispatch else 'Event Event'))
        s=change(s,'case "open":','case "split":return s.start(q,r)\n case "open":if r!=nil&&r.Status=="parts"{return fail("conflict")}')
        s=change(s,'return r.view()','if r.Status=="parts"{return r.parts()};return r.view()')
        s=change(s,'default:return fail("unsupported")','case '+('"ship","stop","pending","ack"' if dispatch else '"apply"')+''':
  if r==nil{return fail("missing")};if r.Status!="parts"{return fail("conflict")};return r.handle(q'''+(',s' if stock else '')+')\n default:return fail("unsupported")')
        s=change(s,'Status string','Status string;Log map[string]Event;'+('Delivered map[string]map[string]bool;' if dispatch else ''))
        api=get('split/events.go.txt')+'\n'+get('split/'+('dispatch' if dispatch else 'apply')+'.go.txt')
        init='Delivered:map[string]map[string]bool{},' if dispatch else ''
        if stock:
            api=change(api,'s.ROLE[q.ID]=','if !s.reserve(q.Items){return fail("conflict")};s.ROLE[q.ID]=')
            api=change(api,'handle(q Request)','handle(q Request,s State)')
            api=change(api,'r.record(ev)','r.record(ev);if ev.Kind=="stop"{s.credit(ev.Items)}')
        # The orders service normally projects its immutable receipt log. Stock normally posts balances eagerly.
        if alt!=orders:
            totals='''h,a,b:=maps.Clone(r.Lines),Units{},Units{}
 for _,ev:=range r.Log{if ev.Kind=="ship"{move(h,a,ev)}else{move(h,b,ev)}}
 return h,a,b'''
            commit=''
        else:
            s=change(s,'Status string;','Status string;Held,Shipped,Released Units;')
            init+='Held:maps.Clone(q.Items),Shipped:Units{},Released:Units{},'
            totals='return r.Held,r.Shipped,r.Released'
            commit='if ev.Kind=="ship"{move(r.Held,r.Shipped,ev)}else{move(r.Held,r.Released,ev)}'
        view=''
        if dispatch:view='parcels:=map[string]Units{};for k,v:=range r.Log{if v.Kind=="ship"{parcels[k]=v.Items}};result["parcels"]=parcels'
        if orders:view='''phase:="mixed"
 switch{
 case len(held)>0&&len(shipped)==0&&len(released)==0:phase="open"
 case len(held)>0:phase="partial"
 case len(shipped)==0:phase="void"
 case len(released)==0:phase="done"
 }
 result["phase"]=phase'''
        s+='\n'+api.replace('INIT',init).replace('TOTALS',totals).replace('COMMIT',commit).replace('NEW_VIEW',view)
    return s.replace('ROLE',dict(stock='Holds',orders='Orders',dispatch='Tickets')[role]),test
def materialize(base,area,role,variant):
    name='example.org/'+role
    body,test=(directory if area=='sync' else commerce)(role,variant!='old',variant=='alt')
    impl='internal/service/'+role+'.go'
    data={'main.go':get('common/main.go.txt').replace('APP',name),'go.mod':'module '+name+'\n\ngo 1.24.0\n',impl:body,'internal/service/legacy_test.go':test}
    for f,b in data.items():put(base/f,b)
    subprocess.run(['gofmt','-w',*sorted(base.rglob('*.go'))],check=True)
    return impl
def env():
    return {**os.environ,'GOCACHE':str(LAB/'gocache'),'GOWORK':'off','GOENV':'off','GOFLAGS':'-p=2','GOPROXY':'off','GOSUMDB':'off','GOTOOLCHAIN':'local','CGO_ENABLED':'0'}
def compile_go(p,binary,regress=True):
    for args in ([['test','-count=1','./...']] if regress else [])+[['build','-trimpath','-o',str(binary),'.']]:
        v=subprocess.run(['go',*args],cwd=p,env=env(),capture_output=True,text=True,timeout=90)
        if v.returncode:raise RuntimeError((str(p),v.stdout,v.stderr))
def zipit(path,entries):
    path.parent.mkdir(exist_ok=True,parents=True)
    with zipfile.ZipFile(path,'w',compression=zipfile.ZIP_DEFLATED) as z:
        for name,data in sorted(entries.items()):
            info=zipfile.ZipInfo(name,(2026,1,1,0,0,0));info.external_attr=0o644<<16
            z.writestr(info,data,compress_type=zipfile.ZIP_DEFLATED)
def files(p):
    return {k.relative_to(p).as_posix():k.read_bytes() for k in p.rglob('*') if k.is_file() and not k.name.startswith('.') and '__pycache__' not in k.parts}
def prepare(work):
    bins=work/'bin';bins.mkdir()
    manifest={}
    with ThreadPoolExecutor(max_workers=4) as pool:
        builds=[]
        for area,roles in PROJECTS.items():
            manifest[area]={}
            for n in ['old','ref','alt']:
                root=work/area/n
                put(root/'TASK.md',get(area+'/TASK.md'))
                put(root/'docs/协议.md',get(area+'/WIRE.md'))
                put(root/'README.md',get('common/README.md'))
                for role in roles:
                    materialize(root/role,area,role,n)
                    builds.append(pool.submit(compile_go,root/role,bins/(role+'-'+n)))
                data=files(root)
                if n=='old':
                    original=data
                    zipit(OUT/'starters'/(area+'.zip'),data)
                else:
                    changed=[k for k in sorted(data) if data[k]!=original[k]]
                    assert len(changed)==len(roles) and all(k.endswith('.go') and not k.endswith('_test.go') for k in changed)
                    patch=''.join(''.join(difflib.unified_diff(original[k].decode().splitlines(True),data[k].decode().splitlines(True),'a/'+k,'b/'+k)) for k in changed)
                    put(OUT/'patches'/(area+'-'+n+'.diff'),patch)
                manifest[area][n]={k:hashlib.sha256(b).hexdigest() for k,b in data.items()}
        for f in builds:f.result()
    put(OUT/'builds.json',json.dumps(manifest,indent=2)+'\n')
if __name__=='__main__':
    root=Path(tempfile.mkdtemp(dir=LAB,prefix='self-'))
    print(root,flush=True)
    prepare(root)
