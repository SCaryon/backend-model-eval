from report import *
from make import zipit
import subprocess,tempfile
def archive():
    results=load(OUT/'results.json')
    assert results['finished']
    entries={}
    for k in files(OUT):
        if '.DS_Store' not in k:entries[k]=(OUT/k).read_bytes()
    for c in results['cases']:
        if c['grade']==None:continue
        key=c['key']
        sub=BASE/key/'submission'
        for name in files(sub):
            entries['evidence/'+key+'/submission/'+name]=(sub/name).read_bytes()
        with tempfile.TemporaryDirectory() as tmp:
            with zipfile.ZipFile(OUT/'starter.zip') as z:z.extractall(tmp)
            subprocess.run(['git','apply','--check',OUT/'evidence'/key/'source.diff'],cwd=tmp,check=True,capture_output=True)
            subprocess.run(['git','apply',OUT/'evidence'/key/'source.diff'],cwd=tmp,check=True,capture_output=True)
            assert files(Path(tmp))==files(sub),key
    for src in [HERE/'isolate.py',HERE/'bridge.go.txt',WORK/'judge.py',WORK/'make.py']:
        entries[src.relative_to(ROOT).as_posix()]=src.read_bytes()
    entries['recheck.py']=(HERE/'recheck.py').read_bytes()
    entries['复核说明.md']='''# Gemini · 拆单履约

在浏览器打开 index.html，也可用 README.md。四份交付的文件清单、模型档位、计时、源代码差异与逐轮业务结果在 evidence 下。源文件已去除客户端生成的编译产物，产物名称和大小留在 receipt.json。控制组只放验收数据。

在解压后的目录运行 `python3 recheck.py` 可验证清单、会话身份记录、源码和分数。`python3 recheck.py --rerun` 用原验收程序在断网容器内重放提交，需要 Docker、Python 3.11+、可用的 /private/tmp 和本机缓存的 Go 1.24.3 镜像。复核不调用模型，容器与本次相同。此复核包只包含验收与试验记录，不含登录资料、原始会话或批量发题入口。

材料仅用于本地复核。开发时只给单独的 starter.zip 和其中的工单。请勿直接在宿主机执行提交源码。
'''.encode()
    for k,b in entries.items():
        assert not k.startswith('/') and '..' not in Path(k).parts
        assert b'/Users/scaryon/' not in b and b'/private/tmp/one-order-' not in b,k
    entries['manifest.sha256']=''.join(sha(b)+'  '+k+'\n' for k,b in sorted(entries.items())).encode()
    path=OUT.parent/(OUT.name+'-复核包.zip')
    zipit(path,entries)
    with tempfile.TemporaryDirectory() as t:
        with zipfile.ZipFile(path) as z:
            assert not z.testzip()
            z.extractall(t)
        subprocess.run([sys.executable,'-B','recheck.py'],cwd=t,check=True)
    print(path,len(entries),path.stat().st_size)
if __name__=='__main__':archive()
