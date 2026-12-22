from billing import *
def run(d,*cmd,stdin=None,canfail=False,envs=None):
    x=subprocess.run(cmd,cwd=d,env={**env(),**(envs or {})},input=stdin,capture_output=True,text=True,timeout=220)
    if not canfail and x.returncode:raise RuntimeError((x.stderr[-470:],x.stdout[-470:]))
    return x
def work(t):
    d=Path(tempfile.mkdtemp(dir=LAB,prefix='bill-'+t+'-'))
    z=readzip(SRC/(t+'.zip'));unpack(z,d)
    inv=json.loads(run(d,Path(os.environ['IM_OLD'])/'count',d).stdout)
    run(d,'go','build','-trimpath','./...')
    run(d,'go','test','-trimpath','-count=1','./...')
    cov=d.parent/(d.name+'-cover');cov.mkdir()
    ex=cov/'play'
    run(d,'go','build','-cover','-trimpath','-o',ex,'./cmd/statement')
    rec=run(d,ex,stdin=(d/'tickets.json').read_text(),envs={'GOCOVERDIR':str(cov)})
    run(d,'go','tool','covdata','textfmt','-i='+str(cov),'-o='+str(cov/'cover'))
    paths=sorted(set(l.split(':')[0].split('cli-cpms/')[-1] for l in (cov/'cover').read_text().splitlines()[1:] if 'cli-cpms/' in l and l.split()[-1]!='0'))
    run(d,'git','apply',OUT/'repair.diff')
    fixed={n:(d/n).read_bytes() for n in files}
    cleanrec=run(d,'go','run','-trimpath','./cmd/statement',stdin=(d/'tickets.json').read_text())
    truth=load(V1/'L-evidence.json')
    for result,phase in [(rec,'before'),(cleanrec,'after')]:
        vals=[json.loads(l) for l in result.stdout.splitlines()]
        assert vals==truth[phase],(t,phase,vals)
    put(d/'internal/replaycheck/probe_test.go',(HERE/'probe.go.txt').read_bytes())
    put(d/'cmd/statement/incident_test.go',(OUT/'witness.go.txt').read_bytes())
    matrix={}
    for bits in ['000','111','100','010','001','110','101','011','message','order','canonical']:
        for i,n in enumerate(files):
            put(d/n,z[n] if bits[i]=='1' else fixed[n])
        if bits=='canonical':
            put(d/files[1],fixed[files[1]].replace(b'q.Set("date_from", p.RawFrom)',b'v,_:=ParseDateTime(p.RawFrom);q.Set("date_from",v.UTC().Format(time.RFC3339Nano))'))
        if bits=='message':put(d/files[2],fixed[files[2]].replace(b'Message: env.StatusMessage}',b'Message: ""}'))
        if bits=='order':put(d/files[1],fixed[files[1]].replace(b'WriteOK(w, out)',b'if len(out)>1 {out[0],out[1]=out[1],out[0]};WriteOK(w, out)'))
        cmd=run(d,'go','test','-json','-trimpath','-count=1','./internal/replaycheck','./cmd/statement',canfail=True)
        scores={r['Test']:r['Action'] for l in cmd.stdout.splitlines() if l.startswith('{') and (r:=json.loads(l)).get('Test') and r['Action'] in ['fail','pass','skip']}
        matrix[bits]=scores
        if bits=='canonical':
            assert cmd.returncode==0 and scores.get('TestContinuation')=='pass', (scores,cmd.stderr[-300:])
        elif bits in ['message','order']:
            assert scores.get('TestPartnerFailure' if bits=='message' else 'TestContinuation')=='fail',scores
        else:
            expect={**truth['matrix'][bits]['checks'],**load(V1/'diagnosis-controls.json')[t][bits]}
            assert scores==expect,(t,bits,scores,cmd.stderr[:300],cmd.stdout[-370:])
    result=dict(archive=sha((SRC/(t+'.zip')).read_bytes()),files=len(inv),code=sum(x['code'] for x in inv.values()),packages=len({Path(s).parent for s in inv}),replayFiles=paths,controls=matrix)
    save(OUT/'controls'/(t+'.json'),result)
    print(t,len(inv),result['code'],len(paths),'OK',flush=True)
if __name__=='__main__':
    with ThreadPoolExecutor(max_workers=3) as pool:list(pool.map(work,['S','M','L']))
