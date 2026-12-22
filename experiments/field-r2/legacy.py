from grade import *
from concurrent.futures import ThreadPoolExecutor
source=SRC/'move.zip'
data=readzip(source)
assert '重试共用'.encode() in data['docs/ops.md']
assert all(data[n]==v for n,v in base('move').items() if not n.startswith('docs/'))
def old():
    with tempfile.TemporaryDirectory(prefix='baseline-') as tmp:
        root=Path(tmp);unpack(data,root)
        r=container(root,'''cp -R /project /tmp/legacy
cd /tmp/legacy
go version
python3 -B dev.py test
python3 -B dev.py demo /tmp/demo
python3 -B -I -''','''
import subprocess,json
for op in ['queue','deliver','deliver']:
    request={'team':'acme','op':op,'room':'review','key':'event'}
    if op=='queue':request['body']='hello'
    raw=subprocess.check_output(['./bin/relay','/tmp/demo'],input=json.dumps(request)+'\\n',text=True)
    print(json.dumps(request,sort_keys=True),'->',raw.strip())
    answer=json.loads(raw)
    assert answer['code']=='ok' and (op=='queue' or answer['seq']==1)
''')
        assert r.returncode==0,(r.stderr[-700:],r.stdout[-350:])
        assert 'Existing client checks passed.' in r.stdout
        save(OUT/'controls/move-legacy.json',dict(archive=sha(source.read_bytes()),image=diagnose.IMAGE,unmodified=True,exit=r.returncode,output=r.stdout.splitlines()))
        print(r.stdout[-460:],flush=True)
with ThreadPoolExecutor(max_workers=2) as p:
    jobs=[p.submit(old),p.submit(calibrate,'move')]
    for j in jobs:j.result()
