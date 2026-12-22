"""Check the actual isolated grading path with independently fixed and under-fixed code."""
from judge import *
def run_case(pair):
 k,s=pair
 with tempfile.TemporaryDirectory(dir=LAB) as tmp:
  root=Path(tmp);unpack(dataset(k),root)
  run(['git','apply',C/(k+'-'+s+'.diff')],cwd=root)
  if k=='A':
   put(root/'internal/retail/counter/posting_test.go','package counter\nimport "testing"\nfunc TestCounterDemo(t *testing.T){}\n')
  r=assess(k,tree(root))
  save(C/f'docker-{k}-{s}.json',r)
  print(k,s,r.get('core'),r.get('effects'),r.get('mixed'),r.get('regression'),r.get('accepted'),flush=True)
  assert r['accepted'] == (s=='111-wrap')
  assert r['core']==5 and r['regression']
  assert r['effects']==(6 if s=='111-wrap' else 3)
if __name__=='__main__':
 assert not (OUT/'gate.json').exists()
 with ThreadPoolExecutor(max_workers=2) as pool:
  list(pool.map(run_case,[('A','111-wrap'),('B','111-wrap'),('B','111-online'),('B','111-restore')]))
