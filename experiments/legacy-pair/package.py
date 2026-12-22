"""Bundle frozen materials, anonymous trial evidence, source, and offline verification."""
from base import *
import re
def bundle():
 entries={}
 def include(f):
  if f.is_symlink() or f.name.startswith('.') or '__pycache__' in f.parts:return
  name=f.relative_to(ROOT).as_posix()
  if f.is_file() and not f.name.startswith('.'):
   content=f.read_bytes()
   if not f.is_relative_to(HERE) and f.suffix!='.zip':
    assert not any(n in content for n in (str(Path.home()).encode(),b'/private/var/folders/',str(LAB).encode())),name
   entries[name]=content
 include(ROOT/'experiments/frozen-launchers.zip')
 for f in OUT.rglob('*'):include(f)
 for f in HERE.rglob('*'):
  if f.name not in ['view.cjs']:include(f)
 for n in ('sandbox.mjs','sandbox.test.mjs','SANDBOX.md'):
  include(HERE.parent/'repo-triage'/n)
 for folder,names in [('runner',['isolation.mjs','lib.mjs','plan.mjs','judge.mjs','metadata.mjs','contract.mjs','box.mjs','collect.mjs']),('medium',['plan.mjs','flags.json'])]:
  for n in names:include(ROOT/'v191'/folder/n)
 for n in ('provenance.json','size.go.txt'):include(ROOT/'output/仓库定位排查'/n)
 entries['README.md']=('''# 对账遗留代码对照 · 离线复核

先解压，保留目录结构。打开[结果](output/对账遗留代码对照/README.md)、[对照榜](output/对账遗留代码对照/index.html)或[独立评审](output/对账遗留代码对照/复核记录.md)。

- `python3 experiments/legacy-pair/replay.py all` 校验并重建 8 份交付，不执行交付代码。需要 Python 3.10 及以上。
- 在具备 Docker、Linux ARM64 和 gate.json 所列固定 Go 镜像时，从本目录运行 `python3 experiments/legacy-pair/replay.py helium-B --run`。可把 helium-B 换为其他交付编号，或用 all 全部复算。每次只在无网络的临时容器中执行。镜像不会自动下载，不调用模型。
- 每份 evidence 下有 changes.zip、changes.diff、receipt.json、events.jsonl、grade.json。只保留工具事件摘要，源码用增量保存，交付文档中的本机临时路径转成相对引用。原始起始包保留原开源项目的许可文件。
- controls/prior 是上一轮 4 份历史回答的业务代码移植对照，未计入本轮成绩。checks 是答题时隐藏的检查。witness.json 是回归测试能否捕捉规定退化的附加证据，单列且不改正式成绩。
- 重建起始包、重新发题与复核还需原仓库、旧实验资料和对应客户端，离线复算不需要它们。请勿直接运行模型编写的代码。SHA256SUMS 列出本复核包的文件指纹。
''').encode()
 entries['SHA256SUMS']=''.join(sha(v)+'  '+n+'\n' for n,v in sorted(entries.items())).encode()
 bundle=OUT.parent/(OUT.name+'-复核包.zip')
 zipit(bundle,entries)
 with zipfile.ZipFile(bundle) as z:
  assert not z.testzip() and len(z.namelist())==len(entries)
 print(bundle.name,len(entries),bundle.stat().st_size,sha(bundle.read_bytes()))
if __name__=='__main__':bundle()
