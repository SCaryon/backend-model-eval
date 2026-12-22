"""Non-scoring check: do the submitted B tests catch a regression on either route?"""
from judge import *
import time
def verify(name):
 dest=OUT/'evidence'/name
 receipt=load(dest/'receipt.json')
 assert receipt['request']['key']=='B'
 if (dest/'witness.json').exists():return
 g=load(dest/'grade.json')
 if g.get('review'):return
 new=readzip(dest/'changes.zip')
 additions={p:v for p,v in new.items() if p in g['tests'] or 'testdata' in Path(p).parts}
 if not additions or g['blocked'] or not g['regression']:
  save(dest/'witness.json',dict(scored=False,available=False,reason='no portable submission'))
  return
 def check(variant):
  with tempfile.TemporaryDirectory(prefix='compat-') as tmp:
   d=Path(tmp);unpack(dataset('B'),d)
   run(['git','apply',C/f'B-111-{variant}.diff'],cwd=d)
   unpack(additions,d)
   return test(d)
 base=check('wrap')
 row=dict(scored=False,available=base['passed'],correct=base,observed={})
 if row['available']:
  for route,variant in [('register','restore'),('rebuild','online')]:
   probe=check(variant)
   names=[n for n,v in probe['cases'].items() if v=='fail' and base['cases'].get(n)=='pass' and g['submitted']['cases'].get(n)=='pass']
   row['observed'][route]=dict(hits=names,trial=probe,detected=True if names else False if probe['passed'] else None)
 save(dest/'witness.json',row)
 print(name,row['available'],{k:v['detected'] for k,v in row['observed'].items()},flush=True)
if __name__=='__main__':
 pending=[m+'-B' for m in FAMILIES]
 with ThreadPoolExecutor(max_workers=1) as pool:
  tasks=[]
  while pending:
   for name in pending[:]:
    path=OUT/'evidence'/name/'grade.json'
    if path.is_file() and 'accepted' in load(path):
     pending.remove(name);tasks.append(pool.submit(verify,name))
   if '--watch' not in sys.argv or not pending:break
   if (WORK/'closed.json').exists() and load(WORK/'closed.json')['remaining']:break
   time.sleep(6)
  for t in tasks:t.result()
