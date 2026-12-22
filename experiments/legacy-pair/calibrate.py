"""Trusted controls only. Candidate submissions must run with judge.py in Docker."""
from base import *
import itertools,random,difflib
def assemble_reference():
 d=Path(tempfile.mkdtemp(prefix='ref-',dir=LAB))
 unpack(dataset('A'),d)
 run(['git','apply',R2/'repair.diff'],cwd=d)
 return {n:(d/n).read_bytes() for n in FILES}
def control(k,t):
 origin=dataset(k)
 for idx,bit in enumerate(t[:3]):
  if bit=='1':origin[FILES[idx]]=correct[FILES[idx]]
 if t=='111-alt':
  origin[FILES[0]]=origin[FILES[0]].replace(b'return t, nil',b'return t.UTC(), nil')
  origin[FILES[1]]=origin[FILES[1]].replace(b'q.Set("date_from", p.RawFrom)',b'q.Set("date_from", p.DateFrom.UTC().Format(time.RFC3339Nano))')
 if t in ('111-wrap','111-alt','111-online','111-restore'):
  if k=='B':
   for n in ('internal/retail/source/reader.go','internal/retail/restore/worker.go'):
    if ('source' in n and t=='111-restore') or ('restore' in n and t=='111-online'):continue
    s=origin[n].decode()
    if t=='111-alt':
     other=dataset('A')
     for key in other:
      if key.startswith('internal/retail/'):origin[key]=other[key]
     break
    if 'source' in n:
     s=s.replace('w.Time, _ = ocpi.ParseDateTime(w.Row.When)','w.Time, _ = ocpi.ParseDateTime(w.Row.When);w.Time=w.Time.Truncate(time.Second)')
     s=s.replace('w.Tag = "retry"','w.Tag = "retry";if w.Row.HTTP==200{w.Tag="manual"}')
     s=s.replace('RawTo: b.End','RawTo: ""')
    else:
     s=s.replace('at, _ := fromFile(v.When)','at, _ := fromFile(v.When);at=at.Truncate(time.Second)')
     s=s.replace('code := "retry"','code := "retry";if item.HTTP==200{code="manual"}')
     s=s.replace('RawTo: x.End','RawTo: ""')
    origin[n]=run(['gofmt'],stdin=s.encode()).stdout
 return origin
def evaluate(pair):
 k,t=pair
 d=Path(tempfile.mkdtemp(prefix='check-'+k+'-'+t+'-',dir=LAB))
 data=control(k,t);unpack(data,d)
 if t in ('000','111-wrap','111-alt','111-online','111-restore'):
  run(['go','test','-trimpath','-mod=vendor','-count=1','./...'],d)
  if t!='000':
   base=dataset(k)
   patch=''.join(''.join(difflib.unified_diff(base[f].decode().splitlines(True),data[f].decode().splitlines(True),'a/'+f,'b/'+f)) for f in sorted(data) if base[f]!=data[f])
   put(C/(k+'-'+t+'.diff'),patch)
 unpack(probes(),d)
 out=run(['go','test','-json','-trimpath','-mod=vendor','-count=1','./internal/replaycheck','./cmd/statement','./internal/shift'],d,allow=True)
 results=cases(out.stdout)
 assert set(results)==set(ALL),(pair,out.stderr[:400],out.stdout[-380:])
 ok=not failed(results)
 assert ok==(out.returncode==0)
 if '-' in t:
  if t in ('111-wrap','111-alt'):assert ok,(pair,failed(results),out.stdout[-620:])
  else:
   assert set(failed(results))==set(SIDES[(3 if t=='111-online' else 0):][:3]+['TestMixedShifts'])
 else:
  for idx,flag in enumerate(t):
   assert results[CORE[idx]]==('pass' if flag=='1' else 'fail'),(pair,results)
   for j in (idx,3+idx):assert results[SIDES[j]]==('fail' if k=='B' and flag=='1' else 'pass'),(pair,results)
  assert results['TestLegacy']=='pass'
  assert results['TestDeskStatement']==('pass' if t=='111' else 'fail')
 return results
def feed():
 r=random.Random(17041)
 inputs=[]
 for i in range(80):
  rows=[]
  for j in range(r.randrange(0,23)):
   line=dict(ID='rec-'+str(j),Device=str(r.choice([0,0,1])),When='2031-05-01T00:00:%02d.%03dZ'%(j//4,r.choice([0,1,200,500,999])),Units=r.randint(1,500),HTTP=r.choice([200,200,503]),Code=r.choice([1000,2001,3100,3750]))
   rows.append(line)
  inputs.append(dict(Store=str(i%7),Clock=1+(i&1),Terminal=1+((i>>1)&1),Dispatch=1+((i>>2)&1),Start='2031-05-01T00:00:00.005Z',End='2031-05-02T00:00:00Z',Offset=i%4,Limit=1+i%5,Rows=rows))
 return json.dumps(inputs).encode()
def baseline(k):
 d=Path(tempfile.mkdtemp(prefix='baseline-'+k+'-',dir=LAB))
 data=dataset(k);unpack(data,d)
 inv=json.loads(run([LAB/'count',d]).stdout)
 dims=dict(code=sum(x['code'] for x in inv.values()),files=len(inv),packages=len({str(Path(n).parent) for n in inv}),archive=sha(starter(k).read_bytes()))
 checks={}
 for cmd,stdin in [('shift',feed()),('statement',data['tickets.json'])]:
  reply=run(['go','run','-trimpath','-mod=vendor','./cmd/'+cmd],cwd=d,stdin=stdin).stdout
  lines=reply.splitlines()
  assert len(lines)==(160 if cmd=='shift' else 4)
  if cmd=='shift':assert all(lines[i]==lines[i+1] for i in range(0,len(lines),2))
  checks[cmd]=dict(rows=len(lines),input=sha(stdin),output=sha(reply))
 return dims,checks
if __name__=='__main__':
 assert not (OUT/'gate.json').exists()
 correct=assemble_reference()
 put(LAB/'count.go',(ROOT/'output/仓库定位排查/size.go.txt').read_bytes())
 run(['go','build','-o',LAB/'count',LAB/'count.go'])
 pairs=[(k,t) for k in KEYS for t in [f'{i:03b}' for i in range(8)]+['111-wrap','111-alt']+(['111-online','111-restore'] if k=='B' else [])]
 with ThreadPoolExecutor(max_workers=4) as pool:
  batched=dict(zip(KEYS,pool.map(baseline,KEYS)))
  assert batched['A'][1]==batched['B'][1],batched
  print(batched,flush=True)
  records={k:{} for k in KEYS}
  for (k,t),r in zip(pairs,pool.map(evaluate,pairs)):
   records[k][t]=r
   print(k,t,failed(r),flush=True)
 assert records['A']['000']==records['B']['000']
 save(C/'calibration.json',dict(dimensions={k:a[0] for k,a in batched.items()},outputs=batched['A'][1],matrix=records))
