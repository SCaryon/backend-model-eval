"""Render only measured outcomes. Interpretive copy is reviewed after all jobs close."""
from analyze import *
from board import titles
from datetime import datetime
def fmt(s):
    n=int(s+.5)
    return f'{n//60}分{n%60:02d}秒'
def span(values):
    a,b=min(values),max(values)
    return str(a) if a==b else f'{a}–{b}'
def measured(counts,rows):
    inventory=load(OUT/'inventory.json')
    rr=sorted(counts,key=lambda f:(-counts[f]['accepted'],f))
    lines=['## 同一强度的对照','','| 模型 | 业务与回归通过 | 合规 AC | 单份交付中位耗时 | 新建测试文件的交付 | 附定位文档¹ |','|---|---:|---:|---:|---:|---:|']
    for family in rr:
        c=counts[family];n=c['deliveries']
        lines.append(f"| {family.title()} | {c['business']}/{n} | {c['accepted']}/{n} | {fmt(c['medianSeconds'])} | {c['tests']}/{n} | {c['notes']}/{sum(x['key']!='move' for x in rows if x['family']==family)} |")
    lines+=['','¹ 对账和多端未读要求 DIAGNOSIS.md。只登记文件是否存在，说明质量没有折算成 AC。修改原有测试文件不算新建。未附自测和自测已通过是两种不同状态。','','每个模型在每份工程只作答一次。**业务通过**表示隐藏检查、固定旧回归和提交内已有测试通过。**合规 AC** 还要求保留明确禁止修改的文件。出现交付违规时，另用原测试配原提交的业务代码核对功能，原始交付仍然保留。没有让答题模型根据失败信息重写。','','## 工程有多大，模型改了多少','','| 工程 | 起始 Go 行数 | 文件 / 包 | 交付改动业务文件 | 涉及包 | 涉及模块 | 新增行 | 删除行 | 业务通过 | 合规 AC |','|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|']
    for key in KEYS:
        group=[x for x in rows if x['key']==key];n=len(group);inv=inventory[key]
        if not group:continue
        changes=[span([x[t] for x in group]) for t in ('codeFiles','packages','modules','plus','minus')]
        lines.append(f"| {titles[key]} | {inv['code']:,} | {inv['files']} / {inv['packages']} | "+' | '.join(changes)+f" | {sum(x['business'] for x in group)}/{n} | {sum(x['accepted'] for x in group)}/{n} |")
    lines+=['','行数按 Linux ARM64 下的 Go 有效代码统计，排除三方依赖、自动生成代码和测试文件。业务改动按新增、删除和变化的非测试 Go 文件计数。增删行按这些文件的文本差异计算，包含注释和格式调整，不拿代码量衡量质量。列的是本次实际跨度，不能推断最少必须改动多少文件。四个独立 Go 模块在同一份交付中，共享一个本地数据目录。','','### 同题扩仓的耗时','','| 模型 | 对账 S | 对账 M | 对账 L | 未读 B | 未读 D | 迁移 |','|---|---:|---:|---:|---:|---:|---:|']
    for f in rr:
        data={r['key']:r for r in rows if r['family']==f}
        parts=[f"[{fmt(data[k]['seconds'])}](evidence/{data[k]['id']}/grade.json)" if k in data else '—' for k in KEYS]
        lines.append('| '+f.title()+' | '+' | '.join(parts)+' |')
    lines+=['','耗时从启动客户端到拿到最终回复，包含模型和工具等待，不含后续验收。按 6 路启动，升到 9 路，单系列并发上限 3 路。每份限时 45 分钟。行内链接打开对应的原始判分。','','## 对照证据','']
    trials=[x for x in rows if x['key']=='move']
    links=[]
    for x in trials:
        n=x['id'];p=OUT/'supplement'/(n+'-previous.json')
        if not p.is_file():continue
        z=load(p)
        if not z['prior']['pass'] and z['frozen']['pass']:
            links.append(f"[{x['family'].title()}](supplement/{n}-previous.json)")
    if links:
        lines.append('**一次就能回切的实现。** '+'、'.join(links)+' 的原交付在 517 条数据上被修订前的检查拒绝，修订后通过。两版观察程序读取同一份已交付的业务源码。该对照在正式作答后另行重放，未用于改变规则。')
    lines+=['','| 模型 | 517 条回切轮数 | 2,049 条 | 8,193 条 | 原提交 |','|---|---:|---:|---:|---|']
    for x in trials:
        vals=[str(k['observed'].get('eastCatchupTicks','未到达')) for k in x['scenarios']]
        lines.append('| '+x['family'].title()+' | '+' | '.join(vals+['—']*(3-len(vals)))+f" | [源码差异](evidence/{x['id']}/changes.diff) |")
    bills=[r for r in rows if r['key'] in ('S','M','L')]
    names=[]
    for x in bills:
        z=OUT/'supplement'/(x['id']+'.json')
        if z.exists() and load(z)['utcReference']['passed']:names.append(f"[{x['id']}](supplement/{x['id']}.json)")
    lines+=['',f"**回归能否抓住根因。** {len(bills)} 份对账交付中，{sum(x.get('witnessed')==3 for x in bills)} 份在原整套交叉回放中检出 3/3。逐条对照每个新增用例在交付版、正确参考版和单缺陷版的表现，有 {sum(x.get('verifiedCauses')==3 for x in bills)} 份能分别指出全部三个缺陷。仅把在前两个版本通过、相应单缺陷版本失败的用例作为检出证据。"]
    if names:
        lines+=['','、'.join(names)+' 的用例还要求统一返回 UTC。参考解原先保留时区，代表同一瞬间也会触发附加断言。把参考解的时区表示统一后，这些测试全部通过。保留原始的不可移植标记与单项证据，未更改任何提交或 AC。']
    lines+=['','**文档变更复核。** Carbon 的迁移交付在 README 末尾加了链接，指向新增的交付说明。题目允许补充说明。[直接保留该文件与使用原文件的两次复核](supplement/carbon-move-docs.json)都通过。没有修改业务源码、旧测试、验收阈值或模型的交付副本。']
    exceptions=[x for x in rows if not x['accepted']]
    if exceptions:
        lines+=['','### 例外交付','']
        for x in exceptions:
            desc=x.get('note') or ('受保护文件发生变更。' if x['contract'] else '未通过验收，详见原判。')
            lines.append(f"- [{x['id']}](evidence/{x['id']}/grade.json)　{desc} [查看代码差异](evidence/{x['id']}/changes.diff)")
    return '\n'.join(lines)+'\n'
def audit_notes(rows):
    reviews=load(OUT/'reviews/records.json')
    events=[(datetime.fromisoformat(r[k]),v) for r in rows for k,v in [('started',1),('ended',-1)]]
    cur=peak=0
    for _,v in sorted(events):cur+=v;peak=max(cur,peak)
    total=(max(t for t,_ in events)-min(t for t,_ in events)).total_seconds()
    used=sum(r['tokens'] for r in rows if r['tokens'])
    failed=[r for r in rows if r['review']]
    return f'''
## 执行与边界

- {len(reviews)} 次只读复核，{len(rows)} 次 agy Gemini Medium 作答，每份均有独立会话和目录，客户端返回的模型标识与请求一致。实际并发峰值 {peak} 路，首份启动至末份交卷为 {fmt(total)}。本轮未调用 GPT 作答。
- agy 自报总用量约 {used:,} tokens，另有只读复核约 {sum(r['usage']['total_tokens'] for r in reviews):,} tokens。记录采用客户端 total_tokens，不推算计费或剩余额度。
- 已显式禁止记忆、旧会话、旧答案和外部搜索。作答工具记录未显示调用外部搜索、记忆或其他助手。agy 未提供本次能验证的内置记忆总开关，因此不能仅凭工具记录保证零隐式上下文。Mac 日常设置不变。
- 核对 {sum(x['resolvedPaths'] for x in rows)} 个因本机路径别名触发的告警。另有 {len(failed)} 份由评审单独核对工具调用，详见每份交付的 path-review.json。每份交付包含原判和增量，文档中指向临时目录的链接改为相对路径，原文哈希另存。
- 所有业务验收使用无网络的 Linux ARM64 容器。每份工程只采样一次，数据为合成数据。单次运行适合展示具体交付差异，不能估算长期成功率或跨代提升比例。

[验收榜](index.html) · [评审及复现](review.md) · [冻结规则](gate.json) · [原始成绩与逐项检出](results.json) · [题包清单](catalog.json)
'''
if __name__=='__main__':
    counts,rows=collect('--final' in sys.argv)
    if '--final' in sys.argv:
        headline=(HERE/'conclusion.md').read_text().strip()
        put(OUT/'README.md',headline+'\n\n'+measured(counts,rows)+audit_notes(rows))
    else:
        put(LAB/'progress-report.md',measured(counts,rows)+audit_notes(rows))
