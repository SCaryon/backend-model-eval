"""Read only sealed submissions, no feedback to clients, independent offline verification."""
from judge import *
from concurrent.futures import wait,FIRST_COMPLETED
import time,traceback
def fingerprint(v):
 return sha(json.dumps(v,ensure_ascii=False,separators=(',',':')).encode())
def worker(j):
 d=WORK/'jobs'/j['id']
 try:
  m=load(d/'attempt.json')
  g=load(OUT/'gate.json')
  plan=load(OUT/'plan.json')
  assert fingerprint(plan)==m['plan'] and fingerprint(g)==plan['policy']['gate']
  for k,v in g['hashes'].items():assert sha((ROOT/k).read_bytes())==v,k
  assert m['stage']=='sealed'
  req=load(d/'request.json')
  assert req['archive']==g['checked'][j['key']] and req['scope']=='assessment-sandbox'
  assert req['promptHash']==sha((plan['policy']['declaration']+'\n\n'+dataset(j['key'])['TASK.md'].decode().strip()).encode())
  receipt=load(d/'receipt.json')
  data=tree(d/'submission')
  assert m['receipt']==fingerprint(receipt) and receipt['files']=={n:sha(b) for n,b in data.items()}
  if not m['usable']:result={'review':'completion or identity','failures':m['failures']}
  elif m['policyAlerts'] and not (d/'disposition.json').is_file():result={'review':'tool audit','alerts':m['policyAlerts']}
  else:
   if m['policyAlerts']:
    adjudication=load(d/'disposition.json')
    assert adjudication['verified'] and adjudication['session']==m['sessionHash']
   print(j['id'],'acceptance',flush=True)
   result=assess(j['key'],data)
  save(d/'grade.json',result)
  print(j['id'],result.get('accepted'),result.get('review'),result.get('failed'),flush=True)
 except Exception as e:
  put(d/'failure.txt',traceback.format_exc()[-1800:])
  save(d/'grade.json',dict(review='environment or receipt',kind=type(e).__name__))
  print(j['id'],'infrastructure',type(e).__name__,flush=True)
def watch():
 jobs=load(OUT/'plan.json')['jobs'];seen=set()
 with ThreadPoolExecutor(max_workers=2) as pool:
  tasks=[]
  while True:
   for j in jobs:
    d=WORK/'jobs'/j['id']
    if j['id'] in seen:continue
    if (d/'grade.json').exists():
     seen.add(j['id']);continue
    if not (d/'attempt.json').exists() or load(d/'attempt.json')['stage']!='sealed':continue
    seen.add(j['id']);tasks.append(pool.submit(worker,j))
   if len(seen)==len(jobs) or (WORK/'closed.json').exists() and len(seen)>=load(WORK/'closed.json')['sealed']:break
   time.sleep(3)
  for t in tasks:t.result()
 print('completed',len(seen),flush=True)
if __name__=='__main__':
 if len(sys.argv)==1:watch()
 else:
  for j in load(OUT/'plan.json')['jobs']:
   if j['id'] in sys.argv[1:]:worker(j)
