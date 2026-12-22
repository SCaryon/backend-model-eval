"""Export only reviewer response and audit facts, not raw agent traces."""
from pathlib import Path
import re,hashlib,json,sys
here=Path(__file__).parent
p=Path(sys.argv[1])
meta=json.loads((p/'takeout-state.json').read_text())
events=[json.loads(l) for l in (p/'takeout.jsonl').read_text().splitlines()]
assert meta['unchanged'] and meta['code']==0 and events[0]['init']['model']==meta['model']
a=events[-1]['result'];assert a['status']=='SUCCESS' and a['response'].strip()
calls=[v['step_update'] for v in events if v.get('step_update',{}).get('tool_name')]
assert all(v['tool_name']=='read_file' for v in calls)
paths=[Path(v['tool_info']['parameters']['Path']).resolve().relative_to((p/'takeout').resolve()).as_posix() for v in calls if v['state']=='DONE']
files=json.loads((p/'takeout-input.json').read_text())['files']
assert set(files)<=set(paths)
review=here/'reviews'/sys.argv[2]
review.mkdir(parents=True,exist_ok=True)
for name,h in files.items():
 b=(p/'takeout'/name).read_bytes()
 assert hashlib.sha256(b).hexdigest()==h
 (review/(name+'.txt')).write_bytes(b)
text=re.sub(r'\]\(file://[^)]+\)',']',a['response']).replace(str(p/'takeout')+'/','')
(review/'opinion.md').write_text(text)
(review/'record.json').write_text(json.dumps(dict(**meta,files=files,reads=paths,usage=a.get('usage')),ensure_ascii=False,indent=2))
print(text[:500])
