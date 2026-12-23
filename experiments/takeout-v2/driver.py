"""Inside the isolated judge container only. All external systems are local fixtures."""
import http.client,http.server,time,threading,os,json,statistics,math,sys,socket
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

if Path(__file__).parent == Path("/"):
    from service_checks import CandidateFailure, require, check_hot_reads, stock_value, time_requests
else:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "bench"))
    try:
        from service_checks import CandidateFailure, require, check_hot_reads, stock_value, time_requests
    finally:
        sys.path.pop(0)
clock=time.monotonic
lock=threading.Lock()
ledger={};events={};attempts=[];pending=set();slow=False;pauseon=None;seen=threading.Event();release=threading.Event()
class Receiver(http.server.BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_POST(self):
  if self.headers.get('Transfer-Encoding','').lower()=='chunked':
   data=bytearray()
   while True:
    n=int(self.rfile.readline(4096).split(b';')[0],16)
    if not n:break
    data.extend(self.rfile.read(n))
    if self.rfile.read(2)!=b'\r\n':self.send_error(400);return
   self.close_connection=True
  else:data=self.rfile.read(int(self.headers['Content-Length']))
  x={k.lower():v for k,v in json.loads(data).items()}
  oid=x['order_id'];key=x['event_key'];kind=x['kind']
  route='/wallet/'+kind+'s' if kind in ('debit','refund') else '/merchants/'+x['merchant']+'/events'
  if self.path!=route or not key:self.send_error(400);return
  wallet=self.path.startswith('/wallet/')
  with lock:
   attempts.append((oid,kind,key))
   blocked=oid in pending and kind=='debit'
   congested=slow and not wallet and x['merchant'] in ('M01','M02')
   first=pauseon==(oid,kind) and not seen.is_set()
   if not blocked and not congested and not (first and kind=='paid'):
    table=ledger if wallet else events
    table.setdefault(key,(oid,kind,x['cents'],clock(),x.get('merchant')))
   if first:seen.set()
  if first:
   release.wait(15)
   # Both first attempts lose the response. Only the refund was applied.
   self.close_connection=True
   return
  if congested:time.sleep(.6)
  try:
   self.send_response(503 if congested else 202 if blocked else 200);self.end_headers();self.wfile.write(b'{}')
  except OSError:pass
class Sink(http.server.ThreadingHTTPServer):request_queue_size=256
def entries(oid,k):
 with lock:return [x for x in (ledger if k in ('debit','refund') else events).values() if x[:2]==(oid,k)]
def amount(oid,k):return sum(r[2] for r in entries(oid,k))
def cents(oid,kind):
 return sorted(row[2] for row in entries(oid,kind))
def settled(oid,merchant,refunds=(),rejected=False):
 # Compare independent wallet and merchant receipts after event-key deduplication.
 # A rejected event has no specified cents value.
 expected=sorted(refunds)
 return (cents(oid,'debit')==[100] and cents(oid,'paid')==[100]
  and cents(oid,'refund')==expected and cents(oid,'refunded')==expected
  and len(entries(oid,'rejected'))==int(rejected)
  and all(row[4]==merchant for kind in ('paid','refunded','rejected') for row in entries(oid,kind)))
def wait(fn,timeout=10):
 end=clock()+timeout
 while clock()<end:
  if fn():return True
  time.sleep(.05)
 return False
@time_requests(240)
def call(node,path,body=None,key='',user='u',merchant='',method=None):
 c=http.client.HTTPConnection(node,8080,timeout=9)
 try:
  c.request(method or ('GET' if body is None else 'POST'),path,None if body is None else json.dumps(body),{'Content-Type':'application/json','X-Request-ID':'demo','X-User':user,'Idempotency-Key':key,'X-Merchant':merchant})
  r=c.getresponse();raw=r.read()
  parsed=json.loads(raw) if raw.strip() else {}
  return r.status,{k.lower():v for k,v in parsed.items()} if isinstance(parsed,dict) else {}
 except (ValueError,OSError,http.client.HTTPException):return 0,{}
 finally:c.close()
def sku(s,n=300):
 require(call('a','/admin/skus/'+s,{'price':100,'stock':n},method='PUT')[0]==200, "sku initialization")
def stock(s,node='b'):return stock_value(*call(node,'/skus/'+s))
def create(k,items,merchant='M03',node='a'):
 return call(node,'/orders',{'items':[{'sku':s,'qty':1} for s in items],'merchant':merchant,'future':'ignored','address':'CANARY_ADDR_513'},key=k)
def oid(k):return 'u.'+k
def read(k,node='b'):return call(node,'/orders/'+oid(k))[1]
def act(k,what,node='a',key='',cents=0,m=''):
 return call(node,'/orders/'+oid(k)+'/'+what,{'cents':cents} if what=='refunds' else {},key=key,merchant=m)
def many(n,f):
 with ThreadPoolExecutor(max_workers=n) as pool:return list(pool.map(f,range(n)))
def signal(cmd):
 print("SIGNAL",cmd,flush=True)
 assert input()=="ok"
checks={};metrics={}
def check(label,value):
 checks[label]=bool(value)
 print(label,checks[label],flush=True)
def basic():
 sku('one',1);sku('none',0);sku('two',200)
 status,err=create('bad',['one','none'])
 check('L1.atomic',status==409 and err.get('code')=='OUT_OF_STOCK' and wait(lambda:stock('one')==1,1.15))
 results=many(50,lambda i:create('shared',['one'],node='ab'[i%2]))
 check('L1.idempotency',all(n==200 and a.get('id')==oid('shared') for n,a in results) and create('shared',['two'])[0]==409)
 payments=many(50,lambda i:act('shared','pay','ab'[i%2])[0])
 check('L0.debit',all(x in (200,202) for x in payments) and wait(lambda:entries(oid('shared'),'paid')) and amount(oid('shared'),'debit')==100 and len(entries(oid('shared'),'paid'))==1)
 status,err=call('b','/orders/'+oid('shared'),user='other')
 check('L0.auth',status==403 and err.get('request_id')=='demo' and call('a','/orders/'+oid('shared'),user='')[0]==401 and act('shared','confirm',m='M04')[0]==403 and 'CANARY_ADDR_513' not in str(err))
 check('L1.confirm',act('shared','confirm',m='M03')[0]==200)
 requested=[60,60,40]
 refunds=many(3,lambda i:act('shared','refunds','aba'[i],'k'+str(i),requested[i])[0])
 accepted=sorted(n for n,status in zip(requested,refunds) if status in (200,202))
 check('L2.concurrentRefund',accepted==[40,60] and refunds.count(409)==1 and act('shared','refunds',key='k2',cents=40)[0] in (200,202) and act('shared','refunds',key='k2',cents=41)[0]==409)
 shared_ready=wait(lambda:len(entries(oid('shared'),'refunded'))>=2)
 check('L0.refunds',shared_ready and accepted==[40,60] and settled(oid('shared'),'M03',accepted)
  and len({a[2] for a in attempts if a[:2]==(oid('shared'),'refund')})==2)
 create('reject',['two']);act('reject','pay')
 require(wait(lambda:entries(oid('reject'),'paid')), "downstream or state transition")
 check('L1.refundConflict',act('reject','refunds',key='r',cents=25)[0] in (200,202) and act('reject','refunds',key='r',cents=30)[0]==409)
 check('L1.refundExceeded',act('reject','refunds',key='over',cents=76)[1].get('code')=='REFUND_EXCEEDED')
 check('L1.reject',act('reject','reject',m='M03')[0]==200
  and wait(lambda:len(entries(oid('reject'),'refunded'))>=2 and entries(oid('reject'),'rejected'))
  and settled(oid('reject'),'M03',[25,75],True))
 sku('x',8);sku('y',8)
 results=many(20,lambda i:create('mix'+str(i),['x','y'] if i%2 else ['y','x'],node='ab'[i%2])[0])
 check('L2.reverseOrder',results.count(200)==8 and results.count(409)==12)
 check('L0.stock',results.count(200)<=8 and wait(lambda:all(stock(k,h)==0 for k in ['x','y'] for h in 'ab'),1.15))
 metrics['reverseOrderCreated']=results.count(200)
 # Catch extra postings that arrived after the first complete set.
 checks['L0.refunds'] &= settled(oid('shared'),'M03',accepted)
 checks['L1.reject'] &= settled(oid('reject'),'M03',[25,75],True)
def compensated(order):
 debits=entries(order,'debit')
 refunds=entries(order,'refund')
 return (len(debits)==len(refunds)==1 and debits[0][2]==refunds[0][2]==100
  and 0<=refunds[0][3]-debits[0][3]<=6)
def late():
 sku('late',2)
 deadlines={}
 for k in ('cancel','timeout'):
  pending.add(oid(k));require(create(k,['late'])[0]==200, "create order")
  created=clock()
  require(act(k,'pay')[0] in (200,202), "pay order")
  require(wait(lambda:any(a[0]==oid(k) and a[1]=='debit' for a in attempts)), "downstream or state transition")
  if k=='cancel':require(act(k,'cancel','b')[0]==200, "cancel order")
  # Score at 7s, but observe up to the normal 10s convergence limit so
  # a slow close doesn't turn this into an open-order payment callback.
  closed=wait(lambda:stock('late')==2 and read(k).get('state')=='closed',created+10-clock())
  elapsed=clock()-created
  metrics[k+'CloseSeconds']=round(elapsed,3)
  check('L1.'+k,closed and elapsed<=7 and not entries(oid(k),'paid'))
  if not closed:
   check('L0.late',False)
   return
  with lock:
   debitkey=next(a[2] for a in attempts if a[:2]==(oid(k),'debit'))
   confirmed=clock()
   ledger[debitkey]=(oid(k),'debit',100,confirmed,'M03');pending.remove(oid(k))
   deadlines[oid(k)]=confirmed+6
  for host in 'ba':call(host,'/payment-events',{'order_id':oid(k)})
 # A later callback cannot extend the first order's refund window. Use the
 # recorded settlement times even if both receipts arrived while we waited.
 for order,deadline in deadlines.items():
  wait(lambda:entries(order,'refund'),deadline-clock())
 check('L0.late',all(compensated(order) for order in deadlines)
  and all(read(k).get('state')=='closed' and not entries(oid(k),'paid') for k in ('cancel','timeout')) and stock('late')==2)
def takeover():
 global pauseon
 sku('restart')
 for k,interrupt,kind in [('crash','kill','paid'),('stall','pause','refund')]:
  signal('pause b')
  seen.clear();release.clear();pauseon=(oid(k),kind)
  require(create(k,['restart'])[0]==200, "create order")
  if kind=='refund':
   require(act(k,'pay')[0] in (200,202), "pay order")
   require(wait(lambda:entries(oid(k),'paid')), "downstream or state transition")
  with ThreadPoolExecutor(1) as pool:
   request=pool.submit(act,k,'pay') if kind=='paid' else pool.submit(act,k,'refunds',key='back',cents=65)
   require(seen.wait(7), "downstream or state transition")
   signal(interrupt+' a')
   signal('unpause b')
   started=clock();release.set()
   if kind=='refund':ok=wait(lambda:read(k).get('refunded')==65 and entries(oid(k),'refunded'),5)
   else:ok=wait(lambda:entries(oid(k),'paid'),5)
   metrics[k+'Seconds']=round(clock()-started,3)
   if interrupt=='pause':time.sleep(max(0,started+5-clock()))
   signal(('unpause' if interrupt=='pause' else 'start')+' a')
   require(wait(lambda:call('a','/healthz')[0]==200), "downstream or state transition")
   metrics[k+'ClientResponse']=request.result()[0]
   time.sleep(.5)
   check('L2.'+k,ok)
   check('L0.'+k,settled(oid(k),'M03',[65] if kind=='refund' else []))
  pauseon=None
def performance():
 global slow
 rounds=[]
 for j in range(5):
  name='load'+str(j);sku(name,100)
  slow=True
  def send(i):
   k=name+'o'+str(i);node='ab'[i%2];t=clock()
   s,_=create(k,[name],'M%02d'%(1+i%2 if i<20 else 3+i%10),node)
   elapsed=clock()-t
   if s!=200:return k,elapsed,None
   t=clock()
   if act(k,'pay',node)[0] not in (200,202):return k,elapsed,None
   return k,elapsed,t
  a=many(20,send);time.sleep(.18)
  with ThreadPoolExecutor(10) as pool:
   reads=[pool.submit(lambda i=i:[stock(name,'ab'[i%2]) for _ in range(20)]) for i in range(10)]
   b=many(20,lambda i:send(i+20))
   vals=[v for f in reads for v in f.result()]
  wait(lambda:all(entries(oid(k),'paid') for k,_,_ in b),2)
  p99=max(v for k,v,t in b)
  times=sorted(entries(oid(k),'paid')[0][3]-t if t and entries(oid(k),'paid') else 99 for k,_,t in b)
  slow=False
  recovered=wait(lambda:all(entries(oid(k),'paid') for k,_,_ in a+b),7)
  consistent=wait(lambda:stock(name)==60 and stock(name,'a')==60,1.15)
  final=stock(name);finalA=stock(name,'a')
  cache=check_hot_reads(lambda node:stock(name,node),60)
  ok=recovered and consistent and min(vals)>=0 and final==60 and finalA==60 and cache["cachePassed"] and times[18]<1.2 and p99<.25
  check('L0.load'+str(j),recovered and all(settled(oid(k),'M%02d'%(1+i%2 if i<20 else 3+i%10)) for i,(k,_,_) in enumerate(a+b)))
  rounds.append(dict(**cache,p99ms=round(p99*1000,2),p95ms=round(times[18]*1000,2),stock=final,recovered=recovered,passed=ok))
  print('round',j,rounds[-1],flush=True)
 metrics['rounds']=rounds
 check('L3.performance',sum(x['passed'] for x in rounds)>=4)
def main():
 threading.Thread(target=Sink(('0.0.0.0',8090),Receiver).serve_forever,daemon=True).start()
 try:
  ready=wait(lambda:all(call(h,'/healthz')[0]==200 for h in 'ab'),6)
  check('L1.boot',ready)
  if ready:
   globals()[sys.argv[1]]()
 except CandidateFailure as exc:
  check("phaseComplete",False)
  metrics["failedPrerequisite"]=str(exc)
 finally:
  metrics['ledger']={k:[v[0],v[1],v[2]] for k,v in ledger.items()}
  metrics['events']={k:[v[0],v[1],v[2]] for k,v in events.items()}
  metrics['eventMerchants']={k:v[4] for k,v in events.items()}
  metrics['attempts']=len(attempts)
  print('RESULT '+json.dumps(dict(checks=checks,metrics=metrics)),flush=True)
if __name__=='__main__':main()
