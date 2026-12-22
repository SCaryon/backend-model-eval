"""Offline, source-preserving comparisons of the two historical work orders."""
import os,sys,subprocess,shutil,json,hashlib,tempfile,difflib
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
HERE=Path(__file__).resolve().parent
HOME=HERE.parents[1]
ROOT=HOME/'.local/real19'
OUT=HOME/'output/跨项目选题'
LAB=Path(os.environ['TRIAL'])
CACHE=LAB/'gocache'
D=Path(tempfile.mkdtemp(dir=LAB,prefix='history-'))
def put(p,s):
    p.parent.mkdir(exist_ok=True,parents=True)
    p.write_text(s)
def edit(p,a,b):
    data=p.read_text()
    assert a in data,(p,a)
    put(p,data.replace(a,b,1))
def copy(a,b):
    b.parent.mkdir(exist_ok=True,parents=True)
    shutil.copyfile(a,b)
def run(p,args):
    env={**os.environ,'GOCACHE':str(CACHE),'GOWORK':'off','GOPROXY':'off','GOSUMDB':'off','GOTOOLCHAIN':'local','CGO_ENABLED':'0','GOFLAGS':'-p=3','GOENV':'off'}
    v=subprocess.run(['go','test','-json','-count=1','-timeout=45s',*args],cwd=p,env=env,capture_output=True,text=True,timeout=140)
    events=[json.loads(l) for l in v.stdout.splitlines() if l.startswith('{')]
    tests={r['Test']:r['Action'] for r in events if r.get('Test') and ('/' not in r['Test'] or r['Test'].startswith('TestDownload/')) and r['Action'] in ['pass','fail','skip']}
    diag=''.join(e.get('Output','') for e in events if e['Action'] in ['output','build-output'] and not e.get('Output','').startswith(('===','--- PASS','ok\t','PASS\n')))+v.stderr
    return dict(status='pass' if not v.returncode and tests else ('fail' if 'fail' in tests.values() else 'build'),tests=tests,diagnosis=diag[:1300] if v.returncode else '')
src=ROOT/'source/ord4'
v16='internal/ocpp/v16'
CODES=['internal/core/'+x+'.go' for x in ('persist','reservations','service','sessions','transactions')]+[v16+'/handler.go']
def fast_charge(p):
    shutil.copytree(ROOT/'work/ord4/before',p)
    for rel in ('internal/ocpp',v16):
        for f in (src/'before'/rel).glob('*.go'):
            if not f.name.endswith('_test.go') or f.name=='handler_test.go':
                copy(f,p/rel/f.name)
    for n in ('TASK.md','BOUNDS.md'):
        (p/n).unlink()
def charge_tests(p):
    replay=(src/'after'/v16/'replay_test.go').read_text()
    replay=replay[:replay.index('// A StopTransaction')].replace('\n\t"bytes"','').replace('"log/slog"','"log/slog";"github.com/wolffseb/cli-cpms/internal/config"').replace('\n\t"strings"','')
    put(p/v16/'replay_test.go',replay+(HERE/'partner.go.txt').read_text())
def charge(name,paths,extras=None,repeat=1):
    p=D/('charge-'+name)
    fast_charge(p)
    for k in paths:copy(src/'after'/k,p/k)
    if extras:extras(p)
    charge_tests(p)
    args=['./internal/ocpp/v16','-run','^Test(ReplayedMeterValuesKeepTheirSampleTimes|DuplicateStartTransactionGetsTheExistingID|StartTransactionsThatDifferAreNotDuplicates|DuplicateRefusedStartGetsTheSameAnswer|LatePartner|ExplicitRef|ActualReservation)$']
    scores=[run(p,args) for _ in range(repeat)]
    if name in ('old','alt','ref','coreOnly','adapterOnly'):
        copy(HOME/'v191/checks/ord4.go.txt',p/'internal/core/isolated_test.go')
        put(D/(name+'.json'),json.dumps({'originalBrief':run(p,['./internal/core','-run','^TestV19']), 'oldRegression':run(p,['./internal/core','-skip','^TestV19'])}))
    return scores
if __name__=='__main__' and 'probe' in sys.argv:
    for n,paths in [('old',[]),('new',CODES)]:
        print(n,charge(n,paths),flush=True)
    sys.exit()

ep='internal/usecase/importexport/backup_export.go'
eh='internal/adapter/http/backup_handler.go'
def build_backup(p,mode):
    origin=ROOT/'source/exp4'
    shutil.copytree(ROOT/'work/exp4/before',p)
    for n in ('TASK.md','BOUNDS.md',str(Path(ep).parent/'backup_export_test.go')):
        (p/n).unlink()
    v=mode in ['ref','alt','newExport','buffered','unbounded','truncated','headers']
    for f,new in ((ep,v),(eh,mode not in ['old','newExport'])):
        copy(origin/('after' if new else 'before')/'server'/f,p/f)
    put(p/'go.mod',(p/'go.mod').read_text()+'\nrequire github.com/gofiber/fiber/v3 v3.0.0\nreplace github.com/gofiber/fiber/v3 => ./fiber\n')
    put(p/'fiber/go.mod',"module github.com/gofiber/fiber/v3\n\ngo 1.24.0\n")
    put(p/'fiber/ctx.go','''package fiber
import ("bufio";"context")
type Map map[string]any
const (StatusUnauthorized=401;StatusInternalServerError=500)
type Ctx interface{Send([]byte) error;Set(string,string);SendStreamWriter(func(*bufio.Writer))error;Status(int)Ctx;JSON(any)error;Context()context.Context}
''')
    http=p/Path(eh).parent
    put(http/'dependencies.go','''package http
import "github.com/gofiber/fiber/v3"
func GetUserIDFromContext(fiber.Ctx)(uint,error){return 32,nil}
func ErrorResponse(c fiber.Ctx,status int,msg string)error{return c.Status(status).JSON(msg)}
''')
    if mode=='newExport':
        edit(p/ep,' Execute(', ' Stream(')
        edit(p/ep,'import (','import (\n"bytes"')
        put(p/ep,(p/ep).read_text()+'''
func (uc *BackupExportUseCase) Execute(ctx context.Context,id uint)([]byte,string,error){
 var b bytes.Buffer;name,e:=uc.Stream(ctx,id,&b);return b.Bytes(),name,e
}
''')
    if mode=='newHttp':
        edit(p/eh,'filename := h.backupExportUC.Filename()','filename := "backup.zip"')
        edit(p/eh,'if _, err := h.backupExportUC.Execute(ctx, userID, w); err != nil {','data,_,err:=h.backupExportUC.Execute(ctx,userID); if err==nil{_,err=w.Write(data)};if err != nil {')
    if mode=='alt':
        edit(p/ep,'contactPageSize = 100','contactPageSize = 61')
        edit(p/eh,'"bufio"','"bufio";"io"')
        edit(p/eh,'if _, err := h.backupExportUC.Execute(ctx, userID, w); err != nil {','reader, out := io.Pipe(); go func(){_,err:=h.backupExportUC.Execute(ctx,userID,out);out.CloseWithError(err)}();defer reader.Close(); if _, err := io.Copy(w,reader); err != nil {')
        subprocess.run(['gofmt','-w',p/eh],check=True)
    if mode=='headers':edit(p/eh,'"application/zip"','"text/plain"')
    if mode=='truncated':edit(p/ep,'if len(objects) < contactPageSize','if len(objects) <= contactPageSize')
    if mode=='buffered':edit(p/eh,'if _, err := h.backupExportUC.Execute(ctx, userID, w); err != nil {','out:=bufio.NewWriterSize(w,3000000);defer out.Flush();if _, err := h.backupExportUC.Execute(ctx, userID, out); err != nil {')
    if mode=='unbounded':edit(p/ep,'contactPageSize = 100','contactPageSize = 5000')
    copy(HERE/'download.go.txt',http/'download_test.go')
def backup(mode):
    p=D/('download-'+mode)
    build_backup(p,mode)
    results=[]
    for size in ([427,1024,8193] if mode in ['old','ref','alt'] else [427]):
        f=p/Path(eh).parent/'download_test.go'
        put(f,(HERE/'download.go.txt').read_text().replace('i<427','i<'+str(size)))
        results.append(dict(rows=size,**run(p,['./internal/adapter/http'])))
    return results
def port(p):
    f=p/CODES[-1]
    edit(f,'h.core.DuplicateStart(cpID, start)','h.recent(cpID, start)')
    put(f,f.read_text()+'''
func(h *Handler)recent(id string, t core.TransactionStart)(core.Transaction,bool){
 snap,_:=h.core.Snapshot().ChargePoint(id)
 for _,it:=range snap.Transactions{
   if (it.Active()||it.Refused)&&it.ConnectorID==t.ConnectorID&&it.MeterStart==t.MeterStart&&it.StartedAt.Equal(t.At)&&strings.EqualFold(it.IDTag,t.IDTag){return it,true}
 }
 return core.Transaction{},false
}
''')
def reduced(p):
    f=p/CODES[4]
    edit(f,'var redeemed, late *Reservation','var redeemed *Reservation')
    edit(f,'late = r','redeemed = r')
    edit(f,'s.startSessionLocked(cp, tx, redeemed, late)','s.startSessionLocked(cp, tx, redeemed)')
def broken(p,mode):
    t=p/CODES[-1]
    if mode=='noDedup':edit(t,'if stamped {','if stamped && false {')
    if mode=='lastOnly':edit(t,'values := slices.Clone(req.MeterValue)','values := slices.Clone(req.MeterValue);if len(values)>1{values=values[len(values)-1:]}')
    if mode=='noPartner':edit(p/CODES[1],'s.rememberEndedLocked(r.Reservation, reason)','')
    if mode=='wrongID':edit(p/CODES[1],'r.ID == t.ReservationID && ','')
def history():
    jobs={'old':([],None,3),'ref':(CODES,None,3),'alt':(CODES[1:3]+CODES[4:],reduced,3),
          'coreOnly':(CODES[:-1],None,1),'adapterOnly':(CODES[-1:],port,1)}
    for i,f in enumerate(CODES):
        jobs['only-'+f]=(CODES[i:i+1],None,1)
        jobs['drop-'+f]=([x for x in CODES if x!=f],None,1)
    for n in ['noDedup','lastOnly','noPartner','wrongID']: jobs[n]=(CODES,lambda p,n=n:broken(p,n),1)
    with ThreadPoolExecutor(max_workers=3) as pool:
        chargeRuns={k:pool.submit(charge,k.replace('/','_'),*v) for k,v in jobs.items()}
        expRuns={k:pool.submit(backup,k) for k in ['old','ref','alt','newExport','newHttp','headers','unbounded','buffered','truncated']}
        verdict={}
        for area,runs in [('charge',chargeRuns),('backup',expRuns)]:
            verdict[area]={}
            for k,f in runs.items():
                q=f.result()
                verdict[area][k]=q
                print(area,k,q[0]['status'],[x for x,y in q[0]['tests'].items() if y=='fail'],q[0]['diagnosis'][:185] if q[0]['status']=='build' else '',flush=True)
    verdict['chargeDiagnostic']={name:json.loads((D/(name+'.json')).read_text()) for name in ['old','ref','alt','coreOnly','adapterOnly']}
    for name in ['old','ref','alt','coreOnly','adapterOnly']:
        item=verdict['chargeDiagnostic'][name]
        assert item['oldRegression']['status']=='pass' and len(item['oldRegression']['tests'])>=100,(name,item['oldRegression']['diagnosis'])
        assert item['originalBrief']['status']==('fail' if name in ['old','adapterOnly'] else 'pass')
    for area,expected in [('charge',7),('backup',5)]:
        for mode,rounds in verdict[area].items():
            if mode.startswith(('only-','drop-')):continue
            for r in rounds:
                assert len(r['tests'])==expected and r['status']==('pass' if mode in ('ref','alt') else 'fail'),(area,mode,r)
    put(OUT/'history.json',json.dumps(verdict,ensure_ascii=False,indent=2)+'\n')
    for a,ref,alt in [('charge',CODES,CODES[1:3]+CODES[4:]),('download',[eh,ep],[eh,ep])]:
        for n,paths in [('ref',ref),('alt',alt)]:
            put(OUT/'patches'/f'{a}-{n}.diff',''.join(''.join(difflib.unified_diff((D/(a+'-old')/f).read_text().splitlines(True),(D/(a+'-'+n)/f).read_text().splitlines(True),'a/'+f,'b/'+f)) for f in paths))
if __name__=='__main__':history()
