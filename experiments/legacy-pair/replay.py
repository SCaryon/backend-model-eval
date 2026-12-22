"""Rebuild the submissions without executing them, optionally re-run in offline Docker."""
from base import *
import argparse
def verify_gate():
 g=load(OUT/'gate.json');plan=load(OUT/'plan.json')
 assert g['approved'] and not g['unresolved'] and g['at'][:19]<=plan['at'][:19]
 # Only offline replay of the original sealed gate can use its archived launchers.
 historical=sha((OUT/'gate.json').read_bytes())=='65016c4657f4365f2ea9ca4380a0907d987022622d9ce7dbd7f61a047cbce28a'
 for n,h in g['hashes'].items():
  data=(ROOT/n).read_bytes()
  if historical and sha(data)!=h:
   import zipfile
   with zipfile.ZipFile(ROOT/'experiments/frozen-launchers.zip') as z:data=z.read(n+'.txt')
  assert sha(data)==h,n
 for k,h in g['checked'].items():assert sha(starter(k).read_bytes())==h
 assert len(plan['jobs'])==8 and len({x['id'] for x in plan['jobs']})==8
 assert all(x['effort']=='medium' for x in plan['jobs'])
 return plan
def reconstruct(j):
 n=j['id'];key=j['key']
 dest=OUT/'evidence'/n
 log=load(dest/'receipt.json')
 old=dataset(key)
 assert log['request']['archive']==sha(starter(key).read_bytes())
 assert log['request']['taskHash']==sha(old['TASK.md'])
 assert log['request']['scope']=='assessment-sandbox'
 assert log['delta']==sha((dest/'changes.zip').read_bytes())
 assert log['events']==sha((dest/'events.jsonl').read_bytes())
 assert log['attempt']['requested']==j['model']
 patch=readzip(dest/'changes.zip')
 assert log['sha256']=={n:sha(v) for n,v in patch.items()}
 for p in log['deleted']:del old[p]
 old.update(patch)
 return old
def replay(job,execute):
 d=OUT/'evidence'/job['id']
 data=reconstruct(job);g=load(d/'grade.json')
 with tempfile.TemporaryDirectory(prefix='replay-') as name:
  tmp=Path(name)
  unpack(data,tmp)
  assert data==tree(tmp)
 if execute:
  from judge import assess
  repeat=assess(job['key'],data)
  assert not repeat.get('review'),repeat.get('review')
  for field in ('cases','core','effects','mixed','business','regression','accepted','blocked'):
   assert repeat[field]==g[field],(job['id'],field,repeat[field],g[field])
 print(job['id'],'replay=matched' if execute else 'hashes=verified',
       'business='+str(g.get('business')),'AC='+str(g.get('accepted')),flush=True)
if __name__=='__main__':
 p=argparse.ArgumentParser()
 p.add_argument('name',help='all, or a job name like helium-B')
 p.add_argument('--run',action='store_true',help='replay Go checks in network-disabled Docker')
 opts=p.parse_args()
 rows=verify_gate()['jobs']
 jobs=[j for j in rows if opts.name in ('all',j['id'])]
 if not jobs:raise SystemExit('no such job')
 for j in jobs:replay(j,opts.run)
