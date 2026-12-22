"""Stage an independent read-only review. No answers or trial scores."""
from base import *
import re,collections
def material():
 a,b=[dataset(k) for k in KEYS]
 diff=[n for n in a if a[n]!=b[n]]
 assert len(diff)==3 and a.keys()==b.keys()
 lines=['# 工程对照','每个答题会话只拿到其中一个工程。提示是统一的禁止记忆和外部搜索声明加 TASK.md 正文。','PUBLIC.txt 是两版共用的工单、文档与附件。DELTA.txt 是两个工程内容有差异的全部文件。SHARED.txt 是其余新增入口和门店代码。其他共用源码在 src/ 下，FILES.txt 为文件表。未附第三方依赖。','CHECK.txt 是答题者看不到的测试，SCORING.txt 为离线判分逻辑。业务结论看原功能及隐藏检查，AC 还需提交内测试通过且不改受保护文件。']
 def collect(items):return '\n\n'.join('---- '+n+' ----\n'+b.decode() for n,b in items)+'\n'
 varying=[(k+'/'+n,v[n]) for k,v in zip(KEYS,[a,b]) for n in diff]
 docs=['TASK.md','README.md','docs/门店交班.md','tickets.json']
 shared=['cmd/statement/main.go','cmd/statement/main_test.go','cmd/shift/main.go','internal/shift/api.go','internal/shift/api_test.go','internal/retail/desk/desk.go','internal/retail/wire/feed.go']
 remaining={'src/'+n:v for n,v in a.items() if n not in diff+docs+shared and not n.startswith('vendor/') and n.endswith(('.go','.mod'))}
 judge=(HERE/'judge.py').read_text().split('def prior(')[0]
 return {**remaining,'INDEX.md':'\n'.join(lines)+'\n','FILES.txt':'\n'.join(sorted(remaining))+'\n','PUBLIC.txt':collect([(n,a[n]) for n in docs]),'SHARED.txt':collect([(n,a[n]) for n in shared]),'DELTA.txt':collect(varying),'CHECK.txt':collect(list(probes().items())),'SCORING.txt':collect([('judge.py',judge.encode()),('base.py',(HERE/'base.py').read_bytes()),('isolated.py',(HERE/'isolated.py').read_bytes())])}
def stage(p):
 assert not p.exists()
 d=p/'pair';d.mkdir(parents=True)
 unpack(material(),d)
 files={n:sha(v) for n,v in tree(d).items()}
 for f in d.rglob('*'):f.chmod(0o555 if f.is_dir() else 0o444)
 d.chmod(0o555)
 save(p/'pair-input.json',dict(files=files))
 put(p/'models.txt',(LAB/'models.txt').read_bytes())
 print('review files',len(files))
def archive(p):
 meta=load(p/'pair-state.json');assert meta['unchanged'] and meta['code']==0
 events=list(map(json.loads,(p/'pair.jsonl').read_text().splitlines()))
 a=events[-1]['result'];assert a['status']=='SUCCESS' and events[0]['init']['model']==meta['model']
 reads=[e['step_update'] for e in events if e.get('step_update',{}).get('tool_name')]
 assert all(r['tool_name']=='read_file' for r in reads)
 files=load(p/'pair-input.json')['files']
 assert files=={n:sha(v) for n,v in tree(p/'pair').items()}
 paths=[]
 for r in reads:
  if r.get('state')!='DONE':continue
  f=Path(r['tool_info']['parameters']['Path'])
  n=(p/'pair'/f).resolve().relative_to((p/'pair').resolve()).as_posix()
  assert n in files
  paths.append(n)
 assert {'PUBLIC.txt','DELTA.txt','CHECK.txt','SCORING.txt','SHARED.txt'}.issubset(paths),paths
 text=re.sub(r'\]\(file://[^)]+\)',']',a['response']).replace(str(p/'pair')+'/','').replace(str(p),'<review>')
 put(OUT/'reviews'/(p.name+'.md'),text)
 save(OUT/'reviews'/(p.name+'.json'),dict(**meta,session=sha(a['conversation_id'].encode()),usage=a['usage'],inputs=files,reads=paths,output=sha(a['response'].encode())))
 print(len(paths),text[:320])
if __name__=='__main__':
 p=LAB/('review-'+sys.argv[2])
 if sys.argv[1]=='stage':stage(p)
 else:archive(p)
