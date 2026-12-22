"""Inventory the local PR file lists, without calling GitHub."""
from pathlib import Path
import json
base=Path('.local/real19')
out=Path('output/跨项目选题')
load=lambda p:json.loads(p.read_text())
pins={s['url']:p.parent.name for p in sorted((base/'source').glob('*/pin.json')) if (s:=load(p))}
rows=[]
for f in sorted((base/'pr').glob('*.files')):
    pr=load(f.with_suffix('.json'))
    paths=[v['filename'] for v in load(f)]
    src=[n for n in paths if n.endswith('.go') and not n.endswith('_test.go') and 'vendor' not in Path(n).parts]
    pkgs={str(Path(n).parent) for n in src}
    local=pins.get(pr['html_url'],'')
    action={'ord4':'恢复协议入口验收','exp4':'恢复调用方验收','im3':'已证单包，保留基础题','ord3':'与补报同工程，避免重复计数','sync':'同包历史样本','im4':'容量策略另需性能基线','exp3':'两套相近 API 的平行修改','cache':'单文件候选'}.get(local,'缺前后源码，留档')
    rows.append(dict(title=pr['title'],url=pr['html_url'],id=f.stem,files=len(src),packages=len(pkgs),local=local,decision=action,paths=src,complete=len(paths)==pr.get('changed_files')))
(out/'candidates.json').write_text(json.dumps(rows,ensure_ascii=False,indent=2)+'\n')
stats=f"本地 {len(rows)} 份历史 PR 文件清单，其中 {sum(r['packages']>1 for r in rows)} 份涉及至少两个 Go 源码目录，{sum(bool(r['local']) for r in rows)} 份有前后快照。"
report=['# 历史候选初筛','',stats,'','按改动路径排除 vendor 和测试文件，不排除生成代码。目录数只用于初筛，没有合并快照的不作难度判断。星号代表文件清单总数未能与元数据对齐。[路径与元数据](candidates.json)','','| 历史记录 | 业务 Go 文件 | 目录 | 选择 |','|---|---:|---:|---|']
for r in sorted(rows,key=lambda r:(not r['local'],-r['packages'],r['id'])):
    report.append(f"| [{r['id']}]({r['url']}){'' if r['complete'] else ' *'} | {r['files']} | {r['packages']} | {r['decision']} |")
(out/'初筛.md').write_text('\n'.join(report)+'\n')
print(stats, [r['local'] for r in rows if r['local']],sum(not r['complete'] for r in rows))
