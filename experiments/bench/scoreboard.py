"""Render one offline standings table. Keep each grader's native scale."""
from collections import defaultdict
from html import escape
from engine import read, write
from ten import ALL as TASKS, REGISTRY, CANDIDATES

NAMES = {key: task["title"] for key, task in {**read(REGISTRY), **CANDIDATES}.items()}
STATES = {"WAIT":"等待或开发中","JUDGE":"验收中","INVALID":"无效","AC":"AC","FAIL":"未通过"}
TITLES = {"calibrate":"参考实现校准 · 无模型成绩","grade":"单份交付验收","run":"模型评测"}


def item_score(row):
    if isinstance(row.get("score"), int):
        return row["score"]
    return 100 if row.get("status") == "AC" else 0


def standings(groups):
    """Rank by total 0-100 score descending, then elapsed ms of scored tasks ascending."""
    scores = []
    for label, items in groups.items():
        graded = [r for r in items if r["status"] in ("AC", "FAIL")]
        accepted = [r for r in graded if r["status"] == "AC"]
        total_score = sum(item_score(r) for r in graded)
        scored_items = [r for r in graded if item_score(r) > 0]
        timed = all(type(r.get("ms")) is int and r["ms"] >= 0 for r in scored_items)
        scores.append(dict(label=label, total=len(items), score=total_score, maxScore=len(items) * 100,
                           fullCount=sum(item_score(r) == 100 for r in graded),
                           ac=len(accepted), counted=len(graded),
                           invalid=sum(r["status"] == "INVALID" for r in items),
                           penaltyMs=sum(r["ms"] for r in scored_items) if timed else None))
    # Standalone grades and reference calibrations have no original development clock.
    # Never give an entry missing a time an artificial zero-second advantage.
    untimed = {s["score"] for s in scores if s["penaltyMs"] is None}
    def key(s):
        return (not s["counted"], -s["score"], 0 if s["score"] in untimed else s["penaltyMs"])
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
    if "opsPerSec" in b:
        parts.append(f"{b['opsPerSec']:,.0f} 次/秒，P99 {b['getP99Us']:.1f} µs，堆 {b['peakHeapInuseMiB']:.1f} MiB")
    if "testDetection" in row:
        d = row["testDetection"]
        parts.append(f"自测检出 {d['detected']}/{d['total']}，独立得分 {d['score']:g}/100"
                     if d.get("score") is not None else "自测检出未测定")
        for key, name in (("service","服务与申请"), ("migration","迁移核心")):
            group = d.get("groups", {}).get(key)
            if group and group.get("score") is not None:
                parts.append(f"{name} {group['detected']}/{group['total']}")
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
        elapsed = clock(score["penaltyMs"]) if score["score"] and score["penaltyMs"] is not None else "—"
        cells=[]
        for r in items:
            jid=r["id"]
            state=r["status"]
            if state in ("AC", "FAIL"):
                pts = item_score(r)
                css = "AC" if pts == 100 else ("PART" if pts > 0 else "FAIL")
                title = f"{pts} / 100"
            else:
                css = state
                title = STATES[state]
            duration = f'<br><small>{clock(r["ms"])}</small>' if "ms" in r else ""
            quality = ""
            if "testDetection" in r:
                value = r["testDetection"].get("score")
                quality = '<br><small>自测检出 ' + (f'{value:g}/100' if value is not None else '未测定') + '</small>'
            cells.append(f'<td><a class="{css}" href="#{jid}">{title}{duration}{quality}</a></td>')
            proof=[]
            for name,text in (("grade.json","逐项验收"),("files.json","代码摘要"),("attempt.json","运行记录"),("detection.json","自测检出证据")):
                if (out/jid/name).is_file():
                    proof.append(f'<a href="{jid}/{name}">{text}</a>')
            breakdown_parts = [f'{b["title"]} {b["score"]}/{b["max"]}' for b in (r.get("scoreBreakdown") or [])]
            if isinstance(r.get("baselineScore"), int) and r["baselineScore"] > 0 and isinstance(r.get("rawScore"), int):
                if r.get("deliveryPenalty"):
                    breakdown_parts.append(f'交付项扣 {r["deliveryPenalty"]} 分')
                breakdown_parts.append(
                    f'原始分 {r["rawScore"]}/100，扣除起始基线 {r["baselineScore"]} 分 → 能力分 {item_score(r)}/100'
                )
            breakdown_txt = " · ".join(breakdown_parts)
            explanation=r.get("error") or (r.get("benchmark") or {}).get("firstFailure") or " / ".join(r.get("failed",[]))
            info=escape(" · ".join(x for x in (metrics(r), breakdown_txt) if x))
            details.append(f'<article id="{jid}"><strong>{display} · {NAMES[r["key"]]}　{title}</strong>'
                           f'<div>{info}</div><div>{escape(explanation)}</div>{"　".join(proof)}</article>')
        table.append(f'<tr><td>{rank or "—"}</td><th>{display}</th><td>{score["score"]}/{score["maxScore"]}</td><td>{elapsed}</td>{"".join(cells)}</tr>')
    write(out/"scores.json",{"mode":plan["mode"],"bankSha256":plan.get("bankSha256"),"scoringSha256":plan.get("scoringSha256"),"finished":finished,"standings":scores,"entries":rows})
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
.AC{{color:#066045;background:#def6ed}}.PART{{color:#0c4a6e;background:#e0f2fe}}.FAIL{{color:#913a1b;background:#ffe9dd}}.INVALID{{color:#704408;background:#fff1c7}}
article{{overflow-wrap:anywhere}}article:target{{border-color:#207db0}}article div,small{{color:#526b7b}}
input{{font:inherit;padding:5px 10px;border:1px solid #cad6e0;border-radius:7px}}
@media(max-width:680px){{body{{margin:12px auto;padding:0 8px}}section,article,header{{padding:13px}}}}</style></head>
<body><header><h1>{heading}</h1><p>{summary} · {escape(plan.get("effort") or "离线")} · {"已完成" if finished else "运行中"}</p></header>
<section><label>筛选 <input type="search" placeholder="模型或客户端" oninput="for (const r of document.querySelectorAll('tbody tr')) r.hidden=!r.cells[1].innerText.toLowerCase().includes(this.value.toLowerCase())"></label>
<table><thead><tr><th>{"名次" if finished else "暂列"}</th><th>参评项</th><th>总分</th><th>有效用时</th>{columns}</tr></thead><tbody>{''.join(table)}</tbody></table>
<p>每题满分 100 分，有一份有效判定即排名。先按总分降序排列，同分按得分题的累计开发毫秒升序排列；两项相同或同分组缺少计时则并列。0 分、无效、排队和验收均不计时。</p>
<p>点击题格查看各维度得分拆解与验收详情。</p>
<small>合规/编译未过计 0 分；部分通过按各题细分测试与性能档位折算 1–99 分；全项达标计 100 分。</small></section>
<p><a href="plan.json">发题计划</a>　<a href="scores.json">全部结果</a></p>{''.join(details)}</body></html>"""
    tmp=out/"index.html.tmp"
    tmp.write_text(page,encoding="utf-8")
    tmp.replace(out/"index.html")
