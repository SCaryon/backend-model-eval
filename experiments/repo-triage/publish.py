from scales import *
local=ROOT/'output/聊天记录在线迁移'
def index():
    result=[]
    for k in ('S','M','L','IM-B','IM-D'):
        z=OUT/'starters'/(k+'.zip')
        info=json.loads((OUT/(k+'-inventory.json')).read_text())
        record=json.loads((OUT/(k+'-evidence.json')).read_text())
        assert sha(z.read_bytes())==record['archive']
        with zipfile.ZipFile(z) as f:
            assert f.testzip()==None
            task=f.read('TASK.md').decode().strip()
            assert len(task)<=60 and '\n' not in task
            assert not any('replaycheck' in n or 'incident_test.go' in n or n.endswith('.diff') for n in f.namelist())
        result.append(dict(key=k,group='unread' if k.startswith('IM') else 'billing',prompt=task,starter='starters/'+k+'.zip',sha=record['archive'],
                inventory=k+'-inventory.json',evidence=k+'-evidence.json',files=info['files'],packages=info['packages'],source=info['physical'],
                code=info['code'],distinct=info['distinct'],executed=len(record.get('replayFiles',[])) or None))
    for g in ('unread','billing'):assert len(set(x['prompt'] for x in result if x['group']==g))==1
    notes=json.loads((local/'evidence.json').read_text())
    assert sum(v['pass'] for v in notes['matrix'].values())==1
    assert sum(v['pass'] for v in notes['solutions'].values())==6
    data=dict(status='offline-calibration',modelCalls=0,groups=2,profiles=result,collaboration={'url':'../聊天记录在线迁移/starter.zip','projects':4,'packages':10,'files':11})
    save(OUT/'catalog.json',data)
    if (HERE/'page.html').exists():put(OUT/'index.html',(HERE/'page.html').read_text().replace('@@DATA@@',json.dumps(data,ensure_ascii=False)))
    return data
def publish():
    index()
    entries={}
    for p in [HERE,HERE.parent/'im-live',OUT,local]:
        for k,b in raw(p).items():entries[(p.relative_to(ROOT)/k).as_posix()]=b
    entries['check.py']=(HERE/'check.py').read_bytes()
    entries['README.md']='''# 后端工单本地复核

[审阅页](output/仓库定位排查/index.html) · [定位与排查](output/仓库定位排查/README.md) · [在线迁移](output/聊天记录在线迁移/README.md)

仅供出题者复核。发题时只解压一个指定的 starter，不附整个压缩包。原项目许可保留在各自工程。所有数据均为合成，未调用模型。

解压后运行 `python3 check.py --hash-only` 核验文件。运行 `python3 check.py` 在独立临时目录重新编译和验证三档对账和两档 IM。`python3 check.py --migration` 单独验证四模块迁移。需要 Git、Go 1.24.3、gofmt、CGO 与本机 C 编译器、Python 3.11+。仅运行可信的固定对照源码，不联网、不使用模型。撤掉迁移代码中的内部依赖时预期会有两个编译错误，单独归类。外部提交使用隔离验收。''' .encode()
    entries['manifest.sha256']=''.join(sha(b)+'  '+k+'\n' for k,b in sorted(entries.items())).encode()
    dest=OUT.parent/'仓库定位与跨项目迁移-离线复核.zip'
    zipit(dest,entries)
    print(dest,len(entries),dest.stat().st_size)
if __name__=='__main__':publish()
