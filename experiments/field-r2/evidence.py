"""Export normalized deltas and anonymous receipts. Exclude raw client history and build products."""
from pack import *
from grade import tree
from functools import lru_cache
from difflib import unified_diff
import re
@lru_cache(maxsize=6)
def basefiles(key):return readzip(SRC/(key+'.zip'))
def is_private(content):
    return re.search(rb'(?i)(---BEGIN .*PRIVATE KEY|(?:ghp_|sk-proj-|AIza)[0-9a-z_-]{22}|/Users/[^/]+/|/private/var/folders/)',content)
def diff_text(a,b,files):
    out=[]
    for n in files:
        before,after=a.get(n,b''),b.get(n,b'')
        if b'\0' in before or b'\0' in after:
            out.append('Binary change '+n+'\n');continue
        lines=unified_diff(before.decode(errors='replace').splitlines(True),after.decode(errors='replace').splitlines(True),
                     'a/'+n if n in a else '/dev/null','b/'+n if n in b else '/dev/null')
        for line in lines:
            out.append(line if line.endswith('\n') else line+'\n\\ No newline at end of file\n')
    return ''.join(out)
def export(j):
    name=j['id'];src=B/'jobs'/name
    dest=OUT/'evidence'/name
    if not (src/'grade.json').exists():return
    g=load(src/'grade.json')
    if (dest/'grade.json').is_file() and g==load(dest/'grade.json') and (dest/'path-review.json').is_file():return
    meta=load(src/'attempt.json')
    manifest=load(src/'receipt.json')
    info=load(src/'request.json')
    assert info['archive']==sha((SRC/(j['key']+'.zip')).read_bytes())
    assert meta['stage']=='sealed' and meta['requested']==j['model']
    a,b=basefiles(j['key']),tree(src/'submission')
    assert manifest['files']=={n:sha(v) for n,v in b.items()}
    files=sorted(n for n in a.keys()|b.keys() if a.get(n)!=b.get(n))
    updates={n:b[n] for n in files if n in b}
    # For a public replay we need no chat content, logs, compiled binaries or caches.
    # Make document links portable. Preserve an audit hash for every changed original.
    workspace=Path((src/'location').read_text())/'project'
    documents={}
    for n,v in list(updates.items()):
        if not n.lower().endswith(('.md','.txt')):continue
        for prefix in [str(workspace.resolve()),str(workspace)]:
            v=v.replace(('file://'+prefix+'/').encode(),b'').replace((prefix+'/').encode(),b'')
        if v!=updates[n]:
            documents[n]=sha(updates[n])
            updates[n]=v
            b[n]=v
    sensitive=[n for n,v in updates.items() if is_private(v)]
    if sensitive:
        print('review file before exporting',name,sensitive,flush=True)
        return
    if is_private(json.dumps(g,ensure_ascii=False).encode()):raise ValueError('inspect grade '+name)
    zipit(dest/'changes.zip',updates)
    put(dest/'changes.diff',diff_text(a,b,files))
    minimal={k:meta.get(k) for k in ('requested','observed','family','key','identity','effort','plan','sessionHash','workspaceHash','started','ended','ms','usable','timeout','events','tools','mode','usage','denied','code','reroutes','policyAlerts','failures')}
    if (src/'path-review.json').is_file():
        audit=load(src/'path-review.json')
        # Only relative paths resolved within this submission are retained.
        save(dest/'path-review.json',audit)
    save(dest/'receipt.json',dict(attempt=minimal,request=info,originalDocumentHashes=documents,changed=files,deleted=[n for n in files if n not in b],
          omittedBuildArtifacts=len(manifest['other']),sha256={n:sha(v) for n,v in updates.items()},
          delta=sha((dest/'changes.zip').read_bytes()),events=sha((src/'events.jsonl').read_bytes())))
    put(dest/'events.jsonl',(src/'events.jsonl').read_bytes())
    save(dest/'grade.json',g)
def all_done():
    for j in load(OUT/'plan.json')['jobs']:export(j)
if __name__=='__main__':
    import time
    while True:
        all_done()
        if '--follow' not in sys.argv:break
        if (B/'closed.json').is_file() and len(list((B/'jobs').glob('*/grade.json')))>=load(B/'closed.json')['sealed'] and not any(load(f).get('reason')=='review tool usage' for f in (B/'jobs').glob('*/grade.json')):break
        time.sleep(8)
