"""Use only final agy messages and tool receipts. Never publish session data."""
from pack import *
import re,collections
def records():
    reviews=[]
    for f in sorted(LAB.glob('review-*/*-state.json')):
        root=f.parent
        meta=load(f);tag=meta['tag']
        name=root.name.removeprefix('review-')
        a=load(root/(tag+'-input.json'))
        if not meta['unchanged'] or meta['code']!=0:
            print('incomplete',name)
            continue
        entries=list(map(json.loads,(root/(tag+'.jsonl')).read_text().splitlines()))
        init=entries[0]['init'];final=entries[-1]['result']
        assert final['status']=='SUCCESS' and init['model']==meta['model']
        calls=[e['step_update'] for e in entries if e.get('step_update',{}).get('tool_name')]
        assert {v['tool_name'] for v in calls}=={'read_file'}
        paths=[]
        for v in calls:
            if v['state']!='DONE':continue
            p=Path(v['tool_info']['parameters']['Path'])
            if not p.is_absolute():p=root/tag/p
            n=p.resolve().relative_to((root/tag).resolve()).as_posix()
            assert sha(p.read_bytes())==a['files'][n]
            paths.append(n)
        assert all(n in paths for n in ('INDEX.md','PUBLIC.txt','CHECK.txt')),(name,paths)
        mm=final['response']
        text=re.sub(r'\]\(file://[^)]+\)',']',mm).replace(str(root/tag)+'/','').replace(str(root),'<review>')
        text=text.replace(str(Path.home()),'<home>')
        put(OUT/'reviews'/(name+'.md'),text.strip()+'\n')
        checks=(root/tag/'CHECK.txt').read_text()
        hidden={}
        for row in checks.split('===== ')[1:]:
            title,body=row.split(' =====\n',1)
            hidden[title]=sha(body.strip().encode())
        assert not any(row['session']==sha(final['conversation_id'].encode()) for row in reviews)
        reviews.append(dict(**meta,name=name,session=sha(final['conversation_id'].encode()),
                    reviewSha256=sha(mm.encode()),inputs=a['versions'],verifier=hidden,
                    tools={'read_file':len(paths)},sources=sorted(set(paths)),usage=final.get('usage')))
    save(OUT/'reviews/records.json',reviews)
    for r in reviews:print(r['name'],r['tools'],list(r['verifier']))
    return reviews
if __name__=='__main__':records()
