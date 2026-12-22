"""Finite, fully offline change-set and behavioral controls for IM-3."""
from judge import *
import difflib
from collections import Counter
names=['drift','latest','reopen','redelivery','floor','empty','missing','unknown','write','group']
cases=['before','after','single','upstreamPair','noCaller','repeat','offByOne','volatile','swallow','negative','noPreview']
failures={'repeat':'redelivery','offByOne':'drift','volatile':'reopen','swallow':'empty','negative':'floor','noPreview':'latest'}
def replace(s,a,b):
    assert s.count(a)==1,(a,s.count(a))
    return s.replace(a,b)
def variant(shape,key):
    origin=WORK/shape/'before'
    merged=WORK/shape/'after'
    src=(origin/CORE).read_text()
    if key in ('before','after'):return {}
    if key=='upstreamPair':
        return {p:(merged/p).read_text() for p in (CORE,COMMON)}
    if key=='noCaller':
        return {CORE:replace((merged/CORE).read_text(),', Caller: "doUnreadCount"','')}
    # Independent one-file fix. Keep the pre-merge notification channel and model layout.
    a=src.index('\t\tif len(seqs) != 0 {',src.index('func (c *Conversation) doUnreadCount('))
    b=src.index('\t\tlatestMsg :=',a)
    old='\t\tc.doUnreadCount(ctx, conversation, tips.HasReadSeq, tips.Seqs)'
    code=src[:a]+'\t\t'+(HERE/'single.go.txt').read_text().strip()+'\n'+src[b:]
    if key!='swallow':code=replace(code,old,old.replace('c.do','return c.do'))
    if key=='repeat':code=replace(code,'if target.IsRead {','if target.IsRead && false {')
    elif key=='offByOne':code=replace(code,'high-hasReadSeq)','high-hasReadSeq+1)')
    elif key=='volatile':
        a=code.index('\t\tif err := c.db.UpdateColumnsConversation(ctx, id,')
        b=code.index('\t\tlatestMsg :=',a)
        code=code[:a]+'\t\tconversation.UnreadCount = int32(left)\n'+code[b:]
    elif key=='negative':code=replace(code,'max(int64(0), high-hasReadSeq)','high-hasReadSeq')
    elif key=='noPreview':
        p=code.index('func (c *Conversation) doUnreadCount(')
        code=code[:p]+replace(code[p:],'if (!latestMsg.IsRead) &&','if false && (!latestMsg.IsRead) &&')
    elif key not in ('single','swallow'): raise ValueError(key)
    return {CORE:code}
def delta(src,override):
    lines=[]; changes={}
    for p,b in sorted(override.items()):
        old=(src/p).read_text()
        if old==b:continue
        part=list(difflib.unified_diff(old.splitlines(True),b.splitlines(True),fromfile='a/'+p,tofile='b/'+p,n=3))
        lines+=part
        changes[p]={'added':sum(l.startswith('+') for l in part[2:]),'deleted':sum(l.startswith('-') for l in part[2:])}
    return ''.join(lines),changes
def result(r):
    assert len(r['tests'])==len(names) and set(r['tests'])==set(names)
    bad=[k for k in names if r['tests'][k]=='FAIL']
    assert r['returncode']==bool(bad) and not any(x in r['output'] for x in ['panic:','DATA RACE','FAIL: TestOffline (timeout'])
    return bad
def test(shape,case,side,override,repeated=False,score=False):
    # A/B and C/D use byte-identical source, compiled once per shape and implementation.
    ids=['A','B'] if shape=='compact' else ['C','D']
    prefix=shape+'-'+case
    patch,changed=delta(WORK/shape/'before',override)
    if patch:save(WORK/'patches'/(prefix+'.diff'),patch)
    data={'shape':shape,'case':case,'changed':changed,'build':[],'rows':[]}
    for race in ([False,True] if repeated else [False]):
        name,b=compile_case(shape,side,case,override,race)
        data['build'].append({'race':race,**b})
        if b['returncode']:
            if score:raise ValueError((name,b['output'][:380]))
            assert '.go:' in b['output'] and re.search('unknown field|undefined|has no field|declared and not used',b['output'])
            break
        # Native SDK module closure, including public entry points, must still build.
        if not race:
            native=box(WORK/'cases'/shape/case,['go','build','./...'])
            data['native']=native
            assert native['returncode']==0,native
        for g in (ids if score else ['CD']):
            for seed in ([3] if race else [0,1,2] if repeated else [0]):
                r=execute(name,seed)
                bad=result(r)
                data['rows'].append({'cell':g,'race':race,'round':seed,'failed':bad,'observed':{k:v for k,v in r['tests'].items()},'log':r['output']})
    dump(WORK/'runs'/(prefix+'.json'),data)
    return data
def edits(shape,key):
    before=WORK/shape/'before';after=WORK/shape/'after'
    if key=='after':
        return {str(p.relative_to(after)):p.read_text() for p in files(after) if p.suffix=='.go' and p.read_bytes()!=(before/p.relative_to(after)).read_bytes()}
    return variant(shape,key)
def common(shape,key):
    over=edits(shape,key)
    data=test(shape,key,'before',over,key in ['before','after','single','upstreamPair','noCaller'],True)
    for r in data['rows']:
        if key in ['single','noCaller','upstreamPair','after']: assert not r['failed'],(key,r['failed'])
        elif key=='before':assert 'drift' in r['failed'] and 'redelivery' in r['failed']
        else:assert failures[key] in r['failed'],(key,r['failed'])
def ablate():
    src=WORK/'original'/'before';merged=WORK/'original'/'after'
    paths=json.loads((SOURCE/'pin.json').read_text())['files']
    allfiles={p:(merged/p).read_text() for p in paths}
    assert allfiles==edits('original','after')
    pairs=[]
    for i,p in enumerate(paths):
        pairs.append(('only-'+str(i+1),{p:allfiles[p]}))
        pairs.append(('without-'+str(i+1),{k:v for k,v in allfiles.items() if k!=p}))
    return pairs
def control(shape):
    # This existing smoke test is unrelated to the ticket and not a dependency of the compact tree.
    if shape=='compact':
        assert not (WORK/shape/'before/pkg/ccontext').exists()
        return
    for side in ['before','after']:
        root=WORK/shape/side
        name='context-'+shape+'-'+side
        b=box(root,['go','test','-c','-o','/bins/'+name,'./pkg/ccontext'])
        assert b['returncode']==0,b
        r=box(None,['/bins/'+name,'-test.v','-test.count=1'],run=True)
        assert r['returncode']==0 and 'PASS: TestName' in r['output']
        dump(WORK/'logs'/(name+'.json'),r)
def main():
    # Prepare the frozen validator and builds on clean inputs only.
    modes=sys.argv[1:] or ['single','control','base','rest','ablate']
    with cf.ThreadPoolExecutor(max_workers=2) as workers:
        todo=[]
        for mode in modes:
            if mode=='ablate':
                for case,over in ablate():todo.append(workers.submit(test,'original',case,'before',over))
            elif mode=='control':
                for shape in ['compact','original']:todo.append(workers.submit(control,shape))
            else:
                for key in (['before','after'] if mode=='base' else cases[3:] if mode=='rest' else [mode]):
                    for shape in ['compact','original']:todo.append(workers.submit(common,shape,key))
        errors=[]
        for f in cf.as_completed(todo):
            try:f.result()
            except Exception as e:
                import traceback
                traceback.print_exc()
                errors.append(str(e))
    if errors:raise SystemExit(repr(errors)[:700])
if __name__=='__main__':main()
