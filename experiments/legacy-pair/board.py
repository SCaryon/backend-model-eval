from base import *
from difflib import SequenceMatcher
from collections import Counter
import time
import evidence
import datetime as dt
def make_row(job):
 key=job['key'];name=job['id']
 d=WORK/'jobs'/name
 entry=dict(**job,state='wait',tries=0)
 if not (d/'attempt.json').exists():return entry
 m=load(d/'attempt.json')
 entry.update(state='work',tries=1,started=m['started'],ms=m.get('ms'),tools=sum(m['tools'].values()))
 if m['stage']!='sealed':return entry
 entry['state']='check'
 if not (d/'grade.json').exists():return entry
 g=load(d/'grade.json')
 if g.get('review'):entry.update(state='review',note='待人工核验');return entry
 entry.update({k:g[k] for k in ('core','effects','mixed','business','blocked','accepted','cases','code','files','tests','regression','packages','documentation','failed')})
 base=dataset(key);plus=minus=0
 for n in g['code']:
  p=d/'submission'/n
  old=base.get(n,b'').splitlines(True)
  new=p.read_bytes().splitlines(True) if p.exists() else []
  for kind,i,j,a,b in SequenceMatcher(None,old,new,autojunk=False).get_opcodes():
   if kind!='equal':plus+=b-a;minus+=j-i
 entry.update(plus=plus,minus=minus,usage=m.get('usage',{}).get('total_tokens'))
 entry['state']='ok' if g['accepted'] else 'bad'
 extra=OUT/'supplement'/(name+'.json')
 if extra.exists():
  check=load(extra)
  entry['witness']={n:v['detected'] for n,v in check['answers'].items()} if check['available'] else {}
 if (OUT/'notes.json').exists():entry['note']=load(OUT/'notes.json').get(name)
 return entry
def snapshot():
 jobs=load(OUT/'plan.json')['jobs'] if (OUT/'plan.json').exists() else [{'family':f,'key':k,'id':f+'-'+k} for f in FAMILIES for k in KEYS]
 rows=[make_row(j) for j in jobs]
 result=dict(stamp=dt.datetime.now().astimezone().isoformat(timespec='seconds'),rows=rows,
  closed=all(r['state'] in ('ok','bad') for r in rows),
  dims=load(C/'calibration.json')['dimensions'],ready=(OUT/'README.md').is_file())
 tmp=OUT/'board.tmp'
 put(tmp,'window.receive('+json.dumps(result,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')+');\n')
 tmp.replace(OUT/'data.js')
 return result
if __name__=='__main__':
 put(OUT/'index.html',(HERE/'board.html').read_bytes())
 while True:
  if (OUT/'plan.json').exists():
   try:evidence.all_done()
   except Exception as e:print('check evidence:',str(e)[:140],flush=True)
  a=snapshot()
  if a['closed'] or '--watch' not in sys.argv:break
  time.sleep(5)
