from make import *
from pathlib import Path
import json
# Package only local materials needed for these controls.
root=HERE.parents[1]
entries={}
put(OUT/'index.html',get('view.html').replace('@@DATA@@',(OUT/'starters.json').read_text()))
def add(f):
    name=f.relative_to(root).as_posix()
    if f.is_file() and '__pycache__' not in name and f.name!='.DS_Store':entries[name]=f.read_bytes()
def save(f,v):entries[f.relative_to(root).as_posix()]=json.dumps(v,ensure_ascii=False,indent=2).encode()
base=root/'.local/real19'
for p in (HERE,OUT,base/'work/ord4/before',base/'work/exp4/before'):
    for f in p.rglob('*'):add(f)
for f in (base/'source').glob('*/pin.json'):add(f)
for f in (base/'pr').glob('*.files'):
    metadata=f.with_suffix('.json')
    data=json.loads(metadata.read_text())
    save(metadata,{k:data[k] for k in ['html_url','title','changed_files']})
    save(f,[{'filename':d['filename']} for d in json.loads(f.read_text())])
for loc in ('ocpp','ocpp/v16'):
    for f in (base/'source/ord4/before/internal'/loc).glob('*.go'):
        if not f.name.endswith('_test.go') or f.name=='handler_test.go':add(f)
for s in ['core/'+x+'.go' for x in ['persist','reservations','service','sessions','transactions']]+['ocpp/v16/handler.go','ocpp/v16/replay_test.go']:
    add(base/'source/ord4/after/internal'/s)
for a in ('after','before'):
    for x in ('adapter/http/backup_handler.go','usecase/importexport/backup_export.go'):add(base/'source/exp4'/a/'server/internal'/x)
add(root/'v191/checks/ord4.go.txt')
im=root/'output/多端未读-2x2'
for f in im.rglob('*'):add(f)
entries['README.md']='''# 后端工单 · 本地审阅

请先打开 [交互页](output/跨项目选题/index.html) 或 [文字版](output/跨项目选题/README.md)。只把 starters 内单个压缩包交给答题者，默认提示只读取该包 TASK.md。总包含答案与隐藏控制，不可作为开发环境。

本包使用 Go 1.24.3、gofmt、Git 与 Python 3.11 或更新版本。保留隐藏目录 .local。运行 `python3 experiments/backend-scope/reproduce.py --check` 检查清单，去掉 --check 在临时目录复算充电、下载与两个自建场景。此前的 IM 只核对 D 组代码一致性。不要将未经信任的外部提交直接交给本地脚本。本工具仅运行本次自建对照，离线，不含模型命令。

原工程许可随对应起始包保留。仅用于小范围本地复核。'''.encode()
entries['manifest.sha256']=''.join(hashlib.sha256(b).hexdigest()+'  '+k+'\n' for k,b in sorted(entries.items())).encode()
zipit(OUT.parent/'跨项目选题-本地复核.zip',entries)
print(len(entries),'files')
