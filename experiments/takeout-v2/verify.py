"""Consistency checks on recorded calibration data. Does not call a model."""
from pathlib import Path
import json,hashlib,zipfile
here=Path(__file__).resolve().parent
bad={'stock-basic':'L0.stock','ddl-basic':'L1.boot','lease-takeover':'L0.stall','late-late':'L0.late','rpc-performance':'L3.performance'}
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def verify():
 results={f.stem:json.loads(f.read_text()) for f in (here/'results').glob('*.json')}
 for mode in ['A','B']:
  for phase in ['basic','late','takeover','performance']:
   key=mode+'-'+phase
   a=results[key]
   assert a['checks']['L1.boot'] and all(a['checks'].values()),key
   m=a['metrics']
   if phase=='basic':
    assert m['reverseOrderCreated']==8
    assert a['stockAudit']==['none|0','one|0','two|199','x|0','y|0']
   if phase=='late':assert a['stockAudit']==['late|2']
   if phase=='takeover':assert a['stockAudit']==['restart|298']
   if phase=='performance':
    assert a['stockAudit']==['load%d|60'%i for i in range(5)]
    assert len(m['rounds'])==5 and sum(r['passed'] for r in m['rounds'])>=4
   for oid in set(r[0] for r in m['ledger'].values()):
    debit=[v[2] for v in m['ledger'].values() if v[:2]==[oid,'debit']]
    credit=[v[2] for v in m['ledger'].values() if v[:2]==[oid,'refund']]
    assert debit==[100] and sum(credit)=={'u.shared':100,'u.reject':100,'u.timeout':100,'u.cancel':100,'u.stall':65}.get(oid,0),oid
    assert sum(1 for v in m['events'].values() if v[:2]==[oid,'paid'])==(0 if phase=='late' else 1)
 for key,expected in bad.items():
  assert results[key]['checks'][expected] is False,key
 for phase in ('basic','late','takeover','performance'):
  alt=json.loads((here/'compatibility'/(phase+'.json')).read_text())
  assert alt['checks']==results['A-'+phase]['checks'],phase
  if phase=='performance':
   assert len(alt['metrics']['rounds'])==5 and sum(r['passed'] for r in alt['metrics']['rounds'])>=4
 partial=json.loads((here/'interruption.json').read_text())
 assert partial['checks']=={'L1.boot':True,'phaseComplete':False,'L0.logs':True}
 assert partial['interrupted']=={'exitCode':1,'requiresReview':True}
 for record in (here/'reviews').glob('*/record.json'):
  for name,sha in json.loads(record.read_text())['files'].items():
   assert digest(record.parent/(name+'.txt'))==sha,name
 for k in ('A','B','rpc'):
  rows=results[k+'-performance']['metrics']['rounds']
  print(k,sum(r['passed'] for r in rows),'/5','max P99',max(r['p99ms'] for r in rows),'max P95',max(r['p95ms'] for r in rows))
 with zipfile.ZipFile(here/'starter.zip') as z:
  assert z.testzip() is None
  assert all(n.startswith('vendor/') or n in ('TASK.md','PRD.md','BOUNDS.md','go.mod','go.sum') for n in z.namelist())
  for n in ('TASK.md','PRD.md','BOUNDS.md'):assert z.read(n)==(here/n).read_bytes()
 for tier in ('medium','high'):
  plan=json.loads((here/tier/'plan.json').read_text())
  # Validate the exact historical launchers without changing the original gate.
  historical=digest(here/tier/'plan.json') in {
   'fe4a143808d6b555f51bf0ae7b88b1e98cf0c88849fb02a7519d5079126249a6',
   'e0c930d6bf60691cd4b992c5b6417987e51f2998e4c645a61decbfe61b7ab67a'}
  for rel,sha in plan['policy']['gate'].items():
   path=(here/rel).resolve()
   actual=digest(path) if path.is_file() else None
   if historical and actual!=sha:
    with zipfile.ZipFile(here.parent/'frozen-launchers.zip') as z:
     actual=hashlib.sha256(z.read(path.relative_to(here.parents[1]).as_posix()+'.txt')).hexdigest()
   assert actual==sha,(tier,rel)
  for job in plan['jobs']:
   sub=here/tier/job['id']
   meta=json.loads((sub/'delivery.json').read_text())
   assert meta['usable'] is True and meta['identity']=='matched',(tier,job['id'])
   with zipfile.ZipFile(sub/'submission.zip') as z:
    assert z.testzip() is None
    archived={n:hashlib.sha256(z.read(n)).hexdigest() for n in z.namelist() if not n.endswith('/')}
    assert archived==meta['files'],(tier,job['id'])
 print('2 reference modes, 5 negative controls and 8 paired trial deliveries verified')
if __name__=='__main__':verify()
