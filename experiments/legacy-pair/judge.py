from base import *
from isolated import test,IMAGE
import unicodedata
def hidden_result(r):
 cases={}
 for name,status in r['cases'].items():
  if '/replaycheck/' in name or name.endswith('/cmd/statement/TestDeskStatement'):
   cases[name.rsplit('/',1)[-1]]=status
 infra=r.get('failure') in ('wall-timeout','empty')
 return dict(cases=cases,core=sum(cases.get(k)=='pass' for k in CORE),
        effects=sum(cases.get(k)=='pass' for k in SIDES),mixed=cases.get('TestMixedShifts')=='pass',
        failed=failed(cases),business=not failed(cases) and r['passed'],infra=infra)
def offline(data):
 with tempfile.TemporaryDirectory(prefix='ledger-case-') as tmp:
  p=Path(tmp);unpack(data,p);return test(p)
def original_passed(report):
 names=('github.com/wolffseb/cli-cpms/cmd/statement/TestOrdinaryStatement',
        'github.com/wolffseb/cli-cpms/internal/shift/TestCounterDemo')
 return report['passed'] and all(report['cases'].get(n)=='pass' for n in names)
def assess(k,submitted):
 old=dataset(k)
 a={unicodedata.normalize('NFC',key):v for key,v in submitted.items()}
 delta=sorted(n for n in a.keys()|old.keys() if a.get(n)!=old.get(n))
 tests=[n for n in delta if n not in old and n.endswith('_test.go') and n in a]
 def forbidden(n):
  if n in old:return not (n.startswith('internal/') and n.endswith('.go') and not n.endswith('_test.go'))
  if 'testdata' in Path(n).parts and not n.startswith('vendor/'):return False
  return (n.startswith(('vendor/','internal/replaycheck/')) or n in probes()
    or Path(n).suffix.lower() in ('.c','.s','.cc','.cpp','.cxx','.h','.syso','.m','.mm','.f','.for','.f90','.swig','.swigcxx')
    or n.endswith(('/go.mod','/go.sum','go.work','go.work.sum'))
    or n.endswith('.go') and not (n.startswith('internal/') or n.startswith('cmd/') and n.endswith('_test.go')))
 blocked=[n for n in delta if forbidden(n)]
 if any(n.startswith('vendor/') or Path(n).name in ('go.mod','go.sum','go.work','go.work.sum') or Path(n).suffix.lower() in ('.c','.cc','.h','.cpp','.s','.syso','.m','.mm','.cxx','.f','.for','.f90','.swig','.swigcxx') for n in blocked):
  return dict(key=k,review='review changed build inputs',blocked=blocked)
 # Preserve all old tests and non-editable inputs for the independent check.
 business={n:v for n,v in a.items() if n.startswith('internal/') and n.endswith('.go') and not n.endswith('_test.go') and n not in blocked}
 stable={n:v for n,v in old.items() if not n.startswith('internal/') or not n.endswith('.go') or n.endswith('_test.go')}
 additional={n:a[n] for n in delta if n not in old and n not in blocked and n not in tests}
 hidden={**stable,**business,**additional,**probes()}
 with ThreadPoolExecutor(max_workers=2) as pool:
  r,own=pool.map(offline,[hidden,a])
 stats=hidden_result(r)
 if stats['infra'] or own.get('failure') in ('wall-timeout','empty'):return dict(key=k,review='environment',hidden=r,submitted=own)
 regression=original_passed(own)
 changes=[n for n in delta if n.startswith('internal/') and n.endswith('.go') and not n.endswith('_test.go')]
 return dict(key=k,**stats,regression=regression,accepted=stats['business'] and regression and not blocked,
             tests=tests,documentation=bool(a.get('DIAGNOSIS.md',b'').strip()),blocked=blocked,files=delta,code=changes,
             packages=len({str(Path(n).parent) for n in changes}),hidden=r,submitted=own)
def prior(pair):
 k,f=pair
 d=R2/'evidence'/(f+'-L')
 m=load(d/'receipt.json')
 assert sha((d/'changes.zip').read_bytes())==m['delta'] and not m['deleted']
 patch={n:v for n,v in readzip(d/'changes.zip').items() if n.endswith('.go') and not n.endswith('_test.go')}
 assert set(patch)==set(FILES)
 for n,v in patch.items():assert m['sha256'][n]==sha(v)
 if k=='A':zipit(C/'prior'/(f+'.zip'),patch)
 data=dataset(k)
 r=offline({**data,**patch,**probes()})
 stats=hidden_result(r)
 out=dict(variant=k,oldSubmission=f+'-L',source=sha((d/'changes.zip').read_bytes()),**stats,raw=r)
 print(k,f,stats['core'],stats['effects'],stats['mixed'],flush=True)
 save(C/'prior'/(k+'-'+f+'.json'),out)
 assert stats['core']==5 and stats['effects']==(6 if k=='A' else 0) and stats['mixed']==(k=='A')
 return out
if __name__=='__main__' and sys.argv[1:]==['prior']:
 assert not (OUT/'gate.json').exists()
 with ThreadPoolExecutor(max_workers=4) as pool:
  rows=list(pool.map(prior,[(k,f) for k in KEYS for f in FAMILIES]))
 save(C/'prior.json',[{k:v for k,v in r.items() if k!='raw'} for r in rows])
