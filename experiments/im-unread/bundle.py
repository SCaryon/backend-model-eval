from report import *
import io, gzip
import re
def page():
    ev=get(OUT/'evidence.json')
    assert ev['analysis']['C']['single']['added']==25 and ev['analysis']['C']['single']['deleted']==24
    assert [ev['shape'][k]['go_files'] for k in ['compact','full']]==[54,166]
    assert all(len(d['hit']['files'])==11 and len(d['hit']['packages'])==4 for d in ev['shape'].values())
    read=lambda p:(HERE/p).read_text()
    d={'shape':ev['shape'],'probes':ev['file_probes'],'checks':ev['analysis']['C'],'mutants':ev['freeze']['mutants'],
       'diff':(OUT/'patches/full-single.diff').read_text(),'business':read('business.md'),'technical':read('technical.md'),
       'bounds':read('bounds.md'),'incident':read('incident.json')}
    raw=json.dumps(d,ensure_ascii=False).replace('<','\\u003c')
    save(OUT/'index.html',read('view.html').replace('@@DATA@@',raw))
    save(OUT/'reproduce.md',read('reproduce.guide'))
    assert not any(needle in (OUT/'evidence.json').read_text() for needle in ['/Users/','/private/tmp/','/var/folders/'])
    for g in CELLS:
        with ZipFile(OUT/'starters'/(g+'.zip')) as z:
            assert z.testzip() is None
            assert len(set(z.namelist()))==len(z.namelist())
            h=sha(''.join(sha(z.read(x))+'  '+x+'\n' for x in sorted(z.namelist(),key=Path)).encode())
            assert h==ev['groups'][g]['tree']
            assert z.read('TASK.md').decode()==d['business']+('\n'+d['technical'] if g in 'AC' else '')
            assert '.git' not in z.namelist() and not any(x.endswith(('blackbox_test.go','desktop_badge_test.go','.diff')) for x in z.namelist())
    for k in ['index.html','README.md','reproduce.md']:
        text=(OUT/k).read_text()
        urls=re.findall(r'href="([^"]+)"',text) if k.endswith('html') else re.findall(r'\]\(([^)]+)\)',text)
        for u in urls:
            if u.startswith('https://'):continue
            assert (OUT/u).is_file(),(k,u)
    save(OUT/'sha256.txt',''.join(sha(p.read_bytes())+'  '+p.relative_to(OUT).as_posix()+'\n' for p in files(OUT) if p.name!='sha256.txt'))
def selected(side):
    data=io.BytesIO()
    path=WORK/'original'/side
    with tarfile.open(fileobj=data,mode='w') as tar:
        for p in files(path):
            name=p.relative_to(path).as_posix()
            if name.startswith('vendor/'):continue
            b=p.read_bytes()
            info=tarfile.TarInfo('openim-sdk-core-'+PIN[side]+'/'+name)
            info.size=len(b)
            tar.addfile(info,io.BytesIO(b))
    return gzip.compress(data.getvalue(),mtime=0)
def buildzip():
    entries=[('output/多端未读-2x2/'+p.relative_to(OUT).as_posix(),p.read_bytes()) for p in files(OUT)]
    entries+=[('experiments/im-unread/'+p.name,p.read_bytes()) for p in files(HERE) if p.parent==HERE and p.suffix in ['.py','.txt','.md','.html','.json','.guide']]
    entries+=[('inputs/im3/'+s+'.tar.gz',selected(s)) for s in PIN]
    entries+=[('inputs/im3/pin.json',(SOURCE/'pin.json').read_bytes())]
    entries+=[('inputs/vendor/'+p.relative_to(DEPS).as_posix(),p.read_bytes()) for p in files(DEPS)]
    entries+=[('README.md',('# 多端未读 · 2×2 离线审阅包\n\n解压后先打开 [交互审阅页](output/多端未读-2x2/index.html)。[文字版](output/多端未读-2x2/README.md)和[复算说明](output/多端未读-2x2/reproduce.md)随附。只有 starters 下的单组压缩包是交付者视角，整个审阅包含答案。仅供本地复核。\n').encode())]
    entries+=[('manifest.sha256',''.join(sha(b)+'  '+k+'\n' for k,b in sorted(entries)).encode())]
    f=OUT.parent/'多端未读-2x2-离线审阅包.zip'
    archive(f,entries)
    print(f,len(entries),f.stat().st_size,sha(f.read_bytes()))
if __name__=='__main__':
    page()
    if 'bundle' in sys.argv:buildzip()
