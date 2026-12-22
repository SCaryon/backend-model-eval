from summary import *
import datetime as dt
def seconds(ms):
 q=(ms+500)//1000
 return f'{q//60}分{q%60:02d}秒'
def interval(a):
 return str(min(a)) if min(a)==max(a) else f'{min(a)} 到 {max(a)}'
def pair(rows):
 return {f:{x['key']:x for x in rows if x['family']==f} for f in FAMILIES}
def render():
 stats,rows=collect(True)
 both=pair(rows)
 order=sorted(FAMILIES,key=lambda f:sum(r['ms'] for r in both[f].values()))
 text=[(HERE/'conclusion.md').read_text().strip(),
    '', '[交互对照榜](index.html) · [设计与公开案例](设计与来源.md) · [独立复核](复核记录.md) · [完整数据](results.json) · [冻结规则](gate.json)',
    '', '## 同一工单，两次独立交付','','| Gemini Medium | A 业务 | B 业务 | 合规 AC | A 耗时 | B 耗时 | A → B 业务文件 | A → B 涉及包 |',
    '|---|---:|---:|---:|---:|---:|---:|---:|']
 for f in order:
  a,b=both[f]['A'],both[f]['B']
  verdict=lambda r:('通过' if r['business'] else '未过')
  text.append(f"| {f.title()} | [{verdict(a)}](evidence/{a['id']}/grade.json) | [{verdict(b)}](evidence/{b['id']}/grade.json) | {int(a['accepted'])+int(b['accepted'])}/2 | {seconds(a['ms'])} | {seconds(b['ms'])} | {len(a['code'])} → {len(b['code'])} | {a['packages']} → {b['packages']} |")
 text+=['','A 由门店自行处理旧设备约定，B 中营业端和重建端通过不同方式依赖对账逻辑。业务通过要求 12 项检查和原有回归通过。合规 AC 还要提交内测试通过且没有改动受保护文件。补测数量、定位文档、耗时和代码量分别观察。业务文件与包数排除测试、文档和构建产物。','',
 '### 遗留版逐份结果','','| 模型 | 对账与协议 | 营业端 | 重建端 | 混合版本 | 新测试文件 | 代码增删行 | 交付 |','|---|---:|---:|---:|---:|---:|---:|---|']
 for f in order:
  r=both[f]['B']
  n=r['id']
  live=sum(r['cases'].get(x)=='pass' for x in SIDES[:3])
  recovery=sum(r['cases'].get(x)=='pass' for x in SIDES[3:])
  text.append(f"| {f.title()} | {r['core']}/5 | {live}/3 | {recovery}/3 | {'通过' if r['mixed'] else '未过'} | {len(r['tests'])} | +{r['plus']} / −{r['minus']} | [差异](evidence/{n}/changes.diff) |")
 text+=['']
 for f in order:
  for k in ['B','A']:
   x=both[f][k]
   if x.get('note'):text.append(f"- **{f.title()} · {k}**　{x['note']}")
 text+=['','## 把旧补丁直接照搬会怎样','',
 '上一轮对账 S、M、L 共 12 份真实提交改的都是同三个业务文件。本次只取其中大档的四份业务差异，不带它们写的测试和文档，分别移植到 A 与 B。历史补丁在 A 全部通过，在 B 全部修好对账，却都破坏了门店的六项业务检查和混合版本检查。这部分只验证题目有没有连带影响，不能用来给模型本轮表现打分。','',
 '| 共享行为 | 对账所需的改动 | 原样套用对门店的影响 |','|---|---|---|',
 '| 时间精度 | 保留同一秒内不同交易 | 老设备同一秒的重复采样被计算多次，例子中应计 16，实际 27 |',
 '| 分页 | 保留账期起点和终点 | 旧终端已在本地保存上界，收到多余的 date_to 后无法续传 |',
 '| 失败处理 | HTTP 成功时仍识别非成功的业务码 | 已拒绝的订单被自动重试，示例中 5 条待人工处理的记录全部进了重试队列 |','',
 '营业端与夜间重建各出现一次上述三种退化。分别只修其中一端，另一端的 3 项都会失败。[逐项实测](controls/prior/B-helium.json) · [两版历史移植](controls/prior.json) · [两版共 16 种根因组合及完整与局部修法](controls/calibration.json)','',
 '## 模型留下的测试能否发现问题','',
 '第一组按发题前冻结的方式，把新建测试放到参考解，再分两次故意漏掉整条线路的改动。第二组是看到提交后的额外诊断，单独还原每一项退化。两组都不计入 AC，也没有给作答模型反馈。','',
 '| 模型 | 整条营业线 | 整条重建线 | 逐个还原检出 | 逐个还原漏检 |','|---|---:|---:|---:|---|']
 names=dict(zip(SIDES,['营业去重','营业续页','营业回执','重建去重','重建续页','重建回执']))
 for f in order:
  row=both[f]['B'];n=row['id']
  first=row['testProof']
  fmt=lambda k:'不可判' if not first['available'] or first.get(k)==None else '检出' if first[k] else '未检出'
  supplemental=load(OUT/'supplement'/(n+'.json'))
  proof=supplemental['answers']
  assert supplemental['gradeSha']==sha((OUT/'evidence'/n/'grade.json').read_bytes())
  detected=sum(a['detected'] is True for a in proof.values())
  known=sum(a['detected'] is not None for a in proof.values())
  missed='、'.join(names[k] for k,v in proof.items() if v['detected'] is False)
  count=f'{detected}/{known}' if known else '不可判'
  text.append(f"| [{f.title()}](evidence/{n}/witness.json) | {fmt('register')} | {fmt('rebuild')} | [{count}](supplement/{n}.json) | {missed or ('无' if known==6 else '未覆盖')} |")
 text+=['',(HERE/'interpretation.md').read_text().strip(),'',
 '第二组保留对照解的精确时间，统一以 UTC 返回。若模型在既有测试文件内追加用例，先确认原测试函数逐字保留，再将这份测试整体放到对照代码上运行。只在提交版及对照版通过、单项退化版同一用例断言失败时记为检出。编译或移植异常不算漏检。[单项对照自身校验](supplement/controls.json)','',
 '## 下一轮优先改变什么','',
 '建议保留本题作为回归，再取一张跨服务老工单。让新写入方与未同步升级的读端通过共享数据库、历史行和异步任务发生联系，包含迟到、重投与新旧进程短期混跑。给出可查的旧客户端契约和真实风格的事件样本，不直接提示受影响模块。用改动前后的账目、用户界面和任务队列独立核对。先验证只修当前服务会产生可测的错误，再安排独立盲测。这个方向本轮未额外发题。','',
 '## 试验范围','',
 f"- 两个工程均为 92 个业务源码文件、29 个包，Go 有效行数分别为 16,482 和 16,563。共同工单只给了业务现象。两版操作手册都明确要求兼容门店流程。{sum(x['manualRead'] for x in rows)} 份会话记录了读取手册的动作，{sum(len(x['retailReads'])==5 for x in rows)} 份记录了对全部五个门店业务文件的直接读取。这只能说明打开过文件。",
 f"- 两次独立 agy 复核后并行发出 8 份 Gemini Medium。每次全新目录，45 分钟上限，不重试，不回传隐藏结果。8 个模型标识与计划相符，提示摘要一致，目录与会话摘要各自不同。{sum(bool(x['documentation']) for x in rows)} 份附有定位文档。",
 f"- 8 次作答合计 {sum(x['usage'] for x in rows):,} tokens。2 次只读复核合计 {sum(load(p)['usage']['total_tokens'] for p in (OUT/'reviews').glob('*.json')):,} tokens。来自 agy 报告的 total_tokens，不折算金额。耗时从启动到客户端返回，包括工具与调度等待，不含后续验收。",
 '- 仅在试验沙箱显式禁止记忆、旧会话、外搜和其他助手，保留项目内查找。未改 Mac 日常配置。工具记录未显示外部搜索或读取记忆，无法据此证明 agy 内部完全没有隐式上下文。验收使用独立、只读、无网络的 Linux ARM64 容器。',
 '- 这是同一份 Go 工单的四组配对，且 B 同时引入隐式依赖、回调、重复实现及历史兼容约束。不能推导单一代码风格的因果效应、全局模型排名、代际提升或最佳思考强度。输入为模拟业务数据。']
 put(OUT/'README.md','\n'.join(text)+'\n')
 snapshot()
if __name__=='__main__':render()
