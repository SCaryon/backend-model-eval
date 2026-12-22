from base import *
from board import snapshot
from evidence import all_done
from replay import verify_gate,reconstruct
from statistics import median
from checkin import fingerprint

def collect(final=False):
 plan=verify_gate()
 gate=load(OUT/'gate.json')
 assert fingerprint(gate)==plan['policy']['gate']
 all_done()
 snap=snapshot()
 result=[]
 for job in plan['jobs']:
  n=job['id'];k=job['key']
  dest=OUT/'evidence'/n
  if not (dest/'grade.json').exists():continue
  row=next(x for x in snap['rows'] if x['id']==n)
  if not row.get('cases'):continue
  m=load(dest/'receipt.json')
  g=load(dest/'grade.json')
  request=m['request'];a=m['attempt'];stage=a['started']
  assert gate['at'][:19]<=plan['at'][:19]<=stage[:19]
  assert a['requested']==job['model'] and a['identity']=='matched' and not a['reroutes'] and a['usable']
  assert not a['policyAlerts'] or (dest/'disposition.json').exists()
  assert a['plan']==fingerprint(plan)
  assert request['scope']=='assessment-sandbox' and request['provider']=='agy' and request['effort']=='medium'
  assert request['promptHash']==sha((plan['policy']['declaration']+'\n\n'+dataset(k)['TASK.md'].decode().strip()).encode())
  assert g['accepted']==(row['state']=='ok')
  assert g['core']==sum(g['cases'].get(x)=='pass' for x in CORE)
  assert g['effects']==sum(g['cases'].get(x)=='pass' for x in SIDES)
  data=reconstruct(job)
  assert not [x for x in a['tools'] if x in ('search_web','read_knowledge','invoke_subagent','web_search')]
  files=set()
  for entry in map(json.loads,(dest/'events.jsonl').read_text().splitlines()):
   if entry.get('state')=='DONE' and entry.get('tool')=='read_file' and 'file' in entry:files.add(entry['file'])
  witness=None
  if k=='B' and (dest/'witness.json').is_file():
   w=load(dest/'witness.json')
   witness={'available':w['available'],**{n:o['detected'] for n,o in w.get('observed',{}).items()}}
  row.update(prompt=request['promptHash'],identity=a['identity'],session=a['sessionHash'],folder=a['workspaceHash'],ended=a['ended'],
             testProof=witness,retailReads=sorted(x for x in files if x.startswith('internal/retail/')),
             manualRead='docs/门店交班.md' in files,reviewed=(dest/'disposition.json').exists())
  result.append(row)
 stats={}
 for k in KEYS:
  rows=[r for r in result if r['key']==k]
  if not rows:continue
  stats[k]=dict(n=len(rows),business=sum(r['business'] for r in rows),accepted=sum(r['accepted'] for r in rows),
   core=sum(r['core']==5 for r in rows),allEffects=sum(r['effects']==6 for r in rows),
   seconds=median(r['ms'] for r in rows)/1000,files=median(len(r['code']) for r in rows),
   packages=median(r['packages'] for r in rows),totalTokens=sum(r.get('usage') or 0 for r in rows))
 if final:
  assert len(result)==8 and snap['closed']
  assert len({r['id'] for r in result})==len({r['session'] for r in result})==len({r['folder'] for r in result})==8
  assert len({r['prompt'] for r in result})==1
  assert all(r['testProof'] is not None for r in result if r['key']=='B')
  assert not {r['session'] for r in result}.intersection(load(f)['session'] for f in (OUT/'reviews').glob('*.json'))
  save(OUT/'results.json',dict(summary=stats,rows=result))
 return stats,result
if __name__=='__main__':
 stats,data=collect('--final' in sys.argv)
 print(stats)
 for r in data:print(r['id'],r['state'],r['core'],r['effects'],r['mixed'],round(r['ms']/1000),len(r['code']),r['packages'],r['testProof'])
