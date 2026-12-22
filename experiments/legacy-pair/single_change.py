"""Exploratory only. Replay six separate compatibility regressions. Never edit active grades."""
from judge import *
from difflib import SequenceMatcher,unified_diff
import time
def examples():
 old=dataset('B')
 with tempfile.TemporaryDirectory(prefix='individual-') as tmp:
  d=Path(tmp);unpack(old,d)
  run(['git','apply',C/'B-111-wrap.diff'],cwd=d)
  clean=tree(d)
 path=FILES[0]
 assert clean[path].count(b'return t, nil')==1
 clean[path]=clean[path].replace(b'return t, nil',b'return t.UTC(), nil')
 scenarios={'complete':clean}
 for path,kind in [('internal/retail/source/reader.go','Register'),('internal/retail/restore/worker.go','Rebuild')]:
  a,b=clean[path].splitlines(True),old[path].splitlines(True)
  edits=[(i,j,k,l) for op,i,j,k,l in SequenceMatcher(None,a,b,autojunk=False).get_opcodes() if op!='equal']
  assert len(edits)==3
  for i,j,k,l in edits:
   before=b''.join(a[i:j])
   category='Clock' if b'Truncate' in before else 'Reader' if b'RawTo' in before else 'Queue'
   name='Test'+kind+category
   assert name not in scenarios
   scenarios[name]={**clean,path:b''.join(a[:i]+b[k:l]+a[j:])}
 assert set(scenarios)==set(SIDES+['complete'])
 return scenarios
def local_control(item):
 n,files=item
 with tempfile.TemporaryDirectory(dir=LAB) as tmp:
  d=Path(tmp);unpack(files|probes(),d)
  res=run(['go','test','-json','-mod=vendor','-trimpath','-count=1','./internal/replaycheck','./cmd/statement','./internal/shift'],d,allow=True)
  result=cases(res.stdout)
  assert len(result)==12,(n,res.stderr[:200])
  assert all(result[k]=='pass' for k in CORE)
  assert [k for k in SIDES if result[k]!='pass']==([] if n=='complete' else [n]),(n,result)
  if n=='complete':assert not res.returncode
  return result
def run_candidate(name,sets):
 path=OUT/'evidence'/name
 g=load(path/'grade.json')
 delta=readzip(path/'changes.zip')
 inputs={p:b for p,b in delta.items() if p.endswith('_test.go') or 'testdata' in Path(p).parts}
 original=dataset('B')
 protected_ok=all(p in original and p in inputs and p.endswith('_test.go') and b'func Test' in original[p] and original[p][original[p].index(b'func Test'):].strip() in inputs[p] for p in g['blocked'])
 data=dict(scored=False,job=name,gradeSha=sha((path/'grade.json').read_bytes()),tests=sorted(inputs),modifiedOriginals=g['blocked'],retained=protected_ok,answers={})
 if not g['regression'] or not inputs or not protected_ok:
  data['available']=False
 else:
  baseline=offline(sets['complete']|inputs)
  data['available']=baseline['passed']
  data['reference']=baseline
  if data['available']:
   for n in SIDES:
    probe=offline(sets[n]|inputs)
    hit=[test for test,v in probe['cases'].items() if v=='fail' and baseline['cases'].get(test)=='pass' and g['submitted']['cases'].get(test)=='pass']
    conclusive=probe['passed'] or bool(hit) and probe.get('failure')=='assertion'
    data['answers'][n]=dict(detected=bool(hit) if conclusive else None,tests=hit,trial=probe)
    print(name,n,data['answers'][n]['detected'],flush=True)
 save(OUT/'supplement'/(name+'.json'),data)
if __name__=='__main__':
 examples_by_test=examples()
 if sys.argv[1:]==['validate']:
  with ThreadPoolExecutor(max_workers=3) as pool:records=dict(zip(examples_by_test,pool.map(local_control,examples_by_test.items())))
  save(OUT/'supplement/controls.json',dict(scored=False,verified=records,artifact=sha(Path(__file__).read_bytes())))
  print('one isolated side regression per control')
 else:
  assert load(OUT/'supplement/controls.json')['artifact']==sha(Path(__file__).read_bytes())
  remaining={f+'-B' for f in FAMILIES if not (OUT/'supplement'/(f+'-B.json')).exists()}
  with ThreadPoolExecutor(max_workers=2) as pool:
   pending=[]
   while remaining:
    for n in sorted(remaining):
     f=OUT/'evidence'/n/'grade.json'
     if not f.exists() or 'accepted' not in load(f):continue
     pending.append(pool.submit(run_candidate,n,examples_by_test))
     remaining.remove(n)
    if '--watch' not in sys.argv or not remaining:break
    time.sleep(5)
   for t in pending:t.result()
