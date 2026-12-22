"""Produce a portable report, source and evidence ZIP, keeping private workspaces out."""
from pack import *
def bundle():
    files={}
    def add(path,name=None):
        key=name or path.relative_to(ROOT).as_posix()
        assert not path.is_symlink()
        b=path.read_bytes()
        if not path.is_relative_to(HERE) and path.suffix in ['.json','.txt','.md','.go','.py','.html','.jsonl','.diff','.js','.mjs']:
            for marker in [str(Path.home()).encode(),str(LAB).encode(),b'/private/var/folders/']:
                assert marker not in b,(key,marker)
        files[key]=b
    for p in OUT.rglob('*'):
        if not p.is_file() or any(k.startswith('.') for k in p.relative_to(OUT).parts):continue
        if p.suffix not in ('.zip','.json','.md','.jsonl','.py','.html','.txt','.diff','.js'):continue
        add(p)
    for p in HERE.iterdir():
        if p.suffix in ('.py','.mjs','.go','.txt','.html') and p.name!='view.cjs':add(p)
    for p in ('sandbox.mjs','sandbox.test.mjs','SANDBOX.md'):
        add(HERE.parent/'repo-triage'/p)
    for group,names in [('runner',['isolation.mjs','lib.mjs','plan.mjs','judge.mjs','metadata.mjs','contract.mjs','box.mjs','collect.mjs']),('medium',['plan.mjs','flags.json'])]:
        for name in names:add(ROOT/'v191'/group/name)
    for p in ('ref.diff','snapshot.diff'):add(MV/p)
    for name in ['prepare.py','review.cjs']:add(B/name,'experiments/field-r2/review/'+name)
    for p in ['provenance.json','size.go.txt']:add(V1/p)
    files['README.md']=('''# 后端工单评测 R2

解压后打开 [验收榜](output/新题修订与试跑/index.html)、[本轮结论](output/新题修订与试跑/README.md) 和 [出题复核](output/新题修订与试跑/review.md)。请保留整个目录结构。输入文件均为合成数据或本地工程快照。第三方代码的许可证保留在各自起始压缩包中。

## 本地复算

- Python 3.10 以上。从当前目录执行 `python3 experiments/field-r2/replay.py all` 校验每份起始包和增量，重建作答目录。这一步不运行提交的代码。
- 在本地具备 Docker、Git 和指定镜像后，例如执行 `python3 experiments/field-r2/replay.py neon-IM-D --run`，可以在无网络的容器内重放这一份交付。镜像标识见 `experiments/field-r2/diagnose.py`。工具不会自动拉取镜像。先确认使用 Linux ARM64。并发实测的调度可能发生变化。
- `evidence` 下每份交付包括代码差异、重建增量、变更清单、匿名事件记录及验收明细。原始客户端对话、工作目录、账号信息、缓存和构建产物不随包发布。每个 `changes.zip` 只含新增或修改的文件，删除清单见 `receipt.json`。
- 目录中的出题构建脚本和作答调度器供审阅。发布物已含冻结的题库和控制组结果。重建出题环境或重新发题另需源工程缓存、相应客户端与授权。离线复算无需模型。
- `SHA256SUMS` 列出包内文件的 SHA-256 值。
''').encode()
    files['SHA256SUMS']=''.join(sha(data)+'  '+key+'\n' for key,data in sorted(files.items())).encode()
    dest=OUT.parent/(OUT.name+'-复核包.zip')
    zipit(dest,files)
    with zipfile.ZipFile(dest) as z:
        assert z.testzip() is None and len(z.namelist())==len(files)
    print(dest.name,len(files),dest.stat().st_size,sha(dest.read_bytes()))
if __name__=='__main__':bundle()
