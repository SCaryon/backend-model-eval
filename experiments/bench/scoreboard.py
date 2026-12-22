"""Render one offline standings table. Keep each grader's native scale."""
from collections import defaultdict
from html import escape
from engine import read, write
from ten import ALL as TASKS, REGISTRY

NAMES = {key: task["title"] for key, task in read(REGISTRY).items()}
STATES = {"WAIT":"等待或开发中","JUDGE":"验收中","INVALID":"无效","AC":"AC","FAIL":"未通过"}
TITLES = {"calibrate":"参考实现校准 · 无模型成绩","grade":"单份交付验收","run":"模型评测"}


def standings(groups):
    """Only an accepted answer contributes time. Equal scores share a place."""
    scores = []
    for label, items in groups.items():
        accepted = [r for r in items if r["status"] == "AC"]
        counted = len(accepted) + sum(r["status"] == "FAIL" for r in items)
        timed = all(isinstance(r.get("ms"), int) and r["ms"] >= 0 for r in accepted)
        scores.append(dict(label=label, total=len(items), ac=len(accepted), counted=counted,
                           invalid=sum(r["status"] == "INVALID" for r in items),
                           penaltyMs=sum(r["ms"] for r in accepted) if timed else None))
    # Standalone grades and reference calibrations have no original development clock.
    # Never give an entry missing a time an artificial zero-second advantage.
    untimed = {s["ac"] for s in scores if s["penaltyMs"] is None}
    def key(s):
        return (not s["counted"], -s["ac"], 0 if s["ac"] in untimed else s["penaltyMs"])
    scores.sort(key=lambda s: (key(s), s["label"]))
    for i, score in enumerate(scores):
        tied = i > 0 and key(scores[i-1]) == key(score)
        score["rank"] = (scores[i-1]["rank"] if tied else i+1) if score["counted"] else None
    return scores


def clock(ms):
    minutes, seconds = divmod((ms + 500) // 1000, 60)
    return f"{minutes} 分 {seconds:02} 秒"


def metrics(row):
    b = row.get("benchmark") or {}
    parts=[]
    if "ms" in row:
        parts.append("开发 " + clock(row["ms"]))
    if row.get("identity"):
        parts.append({"matched":"型号回报匹配","mismatch":"型号不符"}.get(row["identity"],"按请求型号列示"))
    if "tier1Total" in b:
        for i in (1,2,3):
            parts.append(f"第 {i} 档 {b[f'tier{i}Passed']}/{b[f'tier{i}Total']}")
        if b.get("peakOrders"):
            parts.append("峰值结果正确" if b.get("peakCorrect") else "峰值结果错误")
            if b.get("peakCorrect"):
                parts.append(f"{b['peakElapsedSec']:.3f} 秒，分配 {b['batchAllocMiB']:.1f} MiB")
    if "opsPerSec" in b:
        parts.append(f"{b['opsPerSec']:,.0f} 次/秒，P99 {b['getP99Us']:.1f} µs，堆 {b['peakHeapInuseMiB']:.1f} MiB")
    if "matches" in row:
        parts.append("与原验收一致" if row["matches"] else "与原验收有差异")
    return " · ".join(parts)


def render(out,plan,rows,finished=False):
    groups=defaultdict(list)
    for r in rows:
        groups[r["label"]].append(r)
    count=lambda group:sum(r["status"]=="AC" for r in group)
    scores=standings(groups)
    table=[]
    details=[]
    for score in scores:
        label, rank = score["label"], score["rank"]
        items = groups[label]
        effort = plan.get("opencode",{}).get(label,{}).get("variant") or plan.get("effort")
        display = escape(label)
        if effort and ":" in label:
            display += " · " + escape(effort)
        elapsed = clock(score["penaltyMs"]) if score["ac"] and score["penaltyMs"] is not None else "—"
        cells=[]
        for r in items:
            jid=r["id"]
            state=r["status"]
            value=f" {r['points']}/{TASKS[r['key']]}" if "points" in r else ""
            title=STATES[state]+value
            duration = f'<br><small>{clock(r["ms"])}</small>' if "ms" in r else ""
            cells.append(f'<td><a class="{state}" href="#{jid}">{title}{duration}</a></td>')
            proof=[]
            for name,text in (("grade.json","逐项验收"),("files.json","代码摘要"),("attempt.json","运行记录")):
                if (out/jid/name).is_file():
                    proof.append(f'<a href="{jid}/{name}">{text}</a>')
            explanation=r.get("error") or (r.get("benchmark") or {}).get("firstFailure") or " / ".join(r.get("failed",[]))
            info=escape(metrics(r))
            details.append(f'<article id="{jid}"><strong>{display} · {NAMES[r["key"]]}　{title}</strong>'
                           f'<div>{info}</div><div>{escape(explanation)}</div>{"　".join(proof)}</article>')
        table.append(f'<tr><td>{rank or "—"}</td><th>{display}</th><td>{count(items)}/{len(items)}</td><td>{elapsed}</td>{"".join(cells)}</tr>')
    write(out/"scores.json",{"mode":plan["mode"],"bankSha256":plan.get("bankSha256"),"finished":finished,"standings":scores,"entries":rows})
    origin=plan.get("origin",plan["mode"])
    heading=("离线复验 · " if plan["mode"]=="replay" else "")+TITLES[origin]
    summary=f'{len(groups)} 组 · {len(plan["tasks"])} 题 · {count(rows)} 份通过 · {sum(r["status"]=="INVALID" for r in rows)} 份无效'
    refresh='' if finished else '<meta http-equiv="refresh" content="3">'
    columns=''.join(f'<th>{NAMES[k]}</th>' for k in plan['tasks'])
    page=f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">{refresh}
<meta name="viewport" content="width=device-width,initial-scale=1"><title>{heading}</title>
<style>body{{max-width:1160px;margin:32px auto;padding:0 16px;background:#f3f6f8;color:#173248;font:15px/1.65 system-ui}}
header,section,article{{background:white;border:1px solid #dce4ea;border-radius:12px;padding:18px 22px;margin:14px 0}}
header{{background:#112d3b;color:white}}h1{{font-size:24px;margin:0}}p{{margin:6px 0}}
section{{overflow:auto}}table{{width:100%;border-collapse:collapse;white-space:nowrap;text-align:left}}
td,th{{padding:11px 9px;border-bottom:1px solid #e6edf0}}a{{color:#096382}}
td a{{display:inline-block;text-decoration:none;background:#e9eff4;color:#496377;font-weight:600;padding:4px 9px;border-radius:6px}}
.AC{{color:#066045;background:#def6ed}}.FAIL{{color:#913a1b;background:#ffe9dd}}.INVALID{{color:#704408;background:#fff1c7}}
article{{overflow-wrap:anywhere}}article:target{{border-color:#207db0}}article div,small{{color:#526b7b}}
input{{font:inherit;padding:5px 10px;border:1px solid #cad6e0;border-radius:7px}}
@media(max-width:680px){{body{{margin:12px auto;padding:0 8px}}section,article,header{{padding:13px}}}}</style></head>
<body><header><h1>{heading}</h1><p>{summary} · {escape(plan.get("effort") or "离线")} · {"已完成" if finished else "运行中"}</p></header>
<section><label>筛选 <input type="search" placeholder="模型或客户端" oninput="for (const r of document.querySelectorAll('tbody tr')) r.hidden=!r.cells[1].innerText.toLowerCase().includes(this.value.toLowerCase())"></label>
<table><thead><tr><th>{"名次" if finished else "暂列"}</th><th>参评项</th><th>AC</th><th>AC 总用时</th>{columns}</tr></thead><tbody>{''.join(table)}</tbody></table>
<p>有一份有效判定即排名。先比 AC 题数，同 AC 比通过题的累计开发用时，按毫秒升序。两项相同或同分组缺少计时则并列。未通过、无效、排队和验收均不计时。</p>
<p>点击题格查看验收详情。各题档位独立，AC 按各题交付条件判定。</p>
<small>对账三档还需峰值结果正确。磁盘 KV 一档即满足基础交付。Raft 和充电串单需通过全部关卡。</small></section>
<p><a href="plan.json">发题计划</a>　<a href="scores.json">全部结果</a></p>{''.join(details)}</body></html>"""
    tmp=out/"index.html.tmp"
    tmp.write_text(page,encoding="utf-8")
    tmp.replace(out/"index.html")
