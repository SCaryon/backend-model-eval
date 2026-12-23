import os,sys,subprocess as sp,time,uuid,json,tempfile,concurrent.futures as cf
from pathlib import Path
here=Path(__file__).resolve().parent
work=here.parents[1]/'.local/takeout'
images=dict(pg='postgres:16-alpine@sha256:e7642ac3e515e24afb33f63eb6a21f3326e4c0ae6110129f5ef206ee48502c93',cache='redis:7-alpine@sha256:7f7d30b7fdd09467bac58198a1f166dd69789d348d4fe859cccb20e0cf287fbe',go='golang:1.24.3-bookworm@sha256:29d97266c1d341b7424e2f5085440b74654ae0b61ecdba206bc12d6264844e21')
def docker(*args,strict=True):
 r=sp.run(['docker',*args],capture_output=True,text=True,timeout=60)
 if strict and r.returncode:raise RuntimeError((args[:3],r.stderr[-350:]))
 return r.stdout.strip()
def trial(mode,phase,binary=None):
 if mode not in ('A','B','ddl','stock','rpc','late','lease','candidate') or (mode=='candidate')!=(binary is not None):raise ValueError('control or candidate binary required')
 if phase not in ('basic','late','takeover','performance'):raise ValueError('phase')
 if binary is not None:binary=Path(binary)
 tag='takeout-'+uuid.uuid4().hex[:10]
 name=lambda k:tag+'-'+k
 tmp=Path(tempfile.mkdtemp(prefix='takeout-',dir='/private/tmp' if Path('/private/tmp').is_dir() else None))
 (tmp/'driver.py').write_bytes((here/'driver.py').read_bytes())
 (tmp/'server').write_bytes((binary or work/'server').read_bytes());(tmp/'server').chmod(0o755)
 print(tmp,flush=True)
 def start(k,img,args,cmd):
  docker('create','--pull=never','--network',tag,'--network-alias',k,'--name',name(k),*args,(tag if k in ('a','b') else images[img]),*cmd)

  if k=='judge':
   docker('cp',str(tmp/'driver.py'),name(k)+':/driver.py')
   docker('cp',str(here.parent/'bench/service_checks.py'),name(k)+':/service_checks.py')
  return docker('start',name(k))
 def app(k):
  env={'CONTROL':mode,'PORT':'8080','ORDER_TTL_MS':'4000','DATABASE_URL':'postgres://postgres@pg/postgres?sslmode=disable','REDIS_URL':'redis://cache:6379','WALLET_BASE_URL':'http://judge:8090','MERCHANT_BASE_URL':'http://judge:8090'}
  return start(k,'go',['--read-only','--user','65532:65532','--cap-drop','ALL','--security-opt','no-new-privileges','--cpus','1','--memory','256m','--pids-limit','150','--tmpfs','/tmp:size=32m',*[v for n,val in env.items() for v in ('-e',n+'='+val)]],['/server'])
 print('start',mode,phase,flush=True)
 docker('network','create','--internal',tag)
 try:
  (tmp/'Dockerfile').write_text('FROM '+images['go']+'\nCOPY --chmod=0555 server /server\n')
  docker('build','--network','none','--pull=false','-t',tag,str(tmp))
  start('pg','pg',['-e','POSTGRES_HOST_AUTH_METHOD=trust','--tmpfs','/var/lib/postgresql/data:rw,size=450m'],['postgres','-c','max_connections=20'])
  start('cache','cache',[],['redis-server','--save','','--appendonly','no'])
  start('judge','go',[],['sleep','900'])
  for _ in range(45):
   if 'accepting connections' in docker('exec',name('pg'),'pg_isready','-h','127.0.0.1','-U','postgres',strict=False):break
   time.sleep(.2)
  else:raise RuntimeError('pg unavailable')
  with cf.ThreadPoolExecutor(2) as pool:list(pool.map(app,'ab'))
  p=sp.Popen(['docker','exec','-i',name('judge'),'timeout','240','python3','-B','/driver.py',phase],stdin=sp.PIPE,stdout=sp.PIPE,stderr=sp.STDOUT,text=True)
  import select
  end=time.time()+300
  paused=set()
  out=''
  while True:
   if time.time()>end:raise TimeoutError(phase)

   line=p.stdout.readline()
   if not line:break
   out+=line
   (tmp/'progress').write_text(out)
   if line.startswith('SIGNAL '):
    _,op,k=line.split()
    assert op in ('pause','unpause','kill','start') and k in ('a','b')
    docker(op,name(k))
    if op=='pause':paused.add(k)
    else:paused.discard(k)
    p.stdin.write('ok\n');p.stdin.flush()
  p.wait(timeout=5)
  for k in paused:docker('unpause',name(k))
  (tmp/'run.log').write_text(out)
  for k in 'ab':
   logs=sp.run(['docker','logs',name(k)],capture_output=True,text=True)
   (tmp/(k+'.log')).write_text(logs.stdout+logs.stderr)
  row=next((line[7:] for line in reversed(out.splitlines()) if line.startswith('RESULT ')), '')
  try:result=json.loads(row)
  except json.JSONDecodeError:result=None
  complete=isinstance(result,dict) and isinstance(result.get('checks'),dict) and isinstance(result.get('metrics'),dict)
  if not complete:result=dict(checks={},metrics={})
  if p.returncode or not complete:
   result['checks']['phaseComplete']=False
   result['interrupted']=dict(exitCode=p.returncode,requiresReview=True)
  result['checks']['L0.logs']=not any('CANARY_ADDR_513' in (tmp/(k+'.log')).read_text() for k in 'ab')
  if mode not in ('ddl','candidate') and result['checks'].get('L1.boot') and 'interrupted' not in result:
   raw=docker('exec',name('pg'),'psql','-U','postgres','-Atc','select sku,n from stock order by sku')
   result['stockAudit']=raw.splitlines()
  print(mode,phase,result['checks'],result['metrics'].get('rounds'),flush=True)
  path=here/'results' if mode!='candidate' else binary.parent;path.mkdir(exist_ok=True)
  (path/(mode+'-'+phase+'.json')).write_text(json.dumps(result,indent=2)+'\n')
  return result
 finally:
  docker('rm','-f','-v',*[name(k) for k in ['a','b','judge','cache','pg']],strict=False)
  docker('network','rm',tag,strict=False)
  docker('image','rm',tag,strict=False)
if __name__=='__main__':
 jobs=[tuple(x.split(':')) for x in sys.argv[1:]]
 with cf.ThreadPoolExecutor(1 if any(j[1]=='performance' for j in jobs) else 2) as pool:
  tasks=[pool.submit(trial,*j) for j in jobs]
  for t in tasks:t.result()
