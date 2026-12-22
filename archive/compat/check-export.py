"""Walk the local export. Verify dimensions, row identities, links and HTML data against the audited summary."""
import csv
import hashlib
import json
from pathlib import Path
import re

root = Path("reports/effort-101")
summary = json.loads((root / "summary.json").read_text(encoding="utf-8"))
doc = (root / "index.html").read_text(encoding="utf-8")
assert summary["release"]
payload = re.search(r'<script type="application/json" id="data">(.*?)</script>', doc, re.S)
web = json.loads(payload.group(1))
for key, source in (("notes", "insights"), ("guidance", "guidance")):
    assert web.pop(key) == json.loads(Path(f"compat/{source}.json").read_text(encoding="utf-8"))
assert web == summary
assert "<script src=" not in doc and "default-src 'none'" in doc
models = summary["models"]
rows = [m for m in models if "cases" in m]
n = len(rows)
limits = {
    "comparison": len(models),
    "cases": summary["tally"]["environments"],
    "compatibility": sum(sum(v["total"] for v in m["control"].values()) for m in rows),
    "isolation": len(summary["coverage"]["sections"]),
    "probes": len(models) * 8,
    "receipts": n * 120,
    "transitions": 40,
    "event-history": 6,
    "retry": 2 * n,
    "shape-pairs": 12 * n,
    "effort-switch": len(summary["swaps"]["records"]),
    "retained-key": len(summary["retained"]["records"]),
}
assert {p.stem for p in root.glob("*.csv")} == set(limits)
exports = {}
for key, count in limits.items():
    with (root / (key + ".csv")).open(encoding="utf-8-sig", newline="") as fp:
        reader = csv.DictReader(fp)
        data = list(reader)
        assert len(data) == count, (key, count)
        assert len(set(reader.fieldnames)) == len(reader.fieldnames)
        assert all(None not in r and None not in r.values() for r in data)
        assert all(not x.startswith(("=", "+", "-", "@")) for r in data for x in r.values())
        exports[key] = data
for m, r in zip(models, exports["comparison"]):
    assert (m["name"], m["effort"]) == (r["模型"], r["档位"])
    if m["phase"] == "done":
        assert int(r["业务通过 /28"]) == m["business"]["pass"]
        assert int(r["隔离通过 /7"]) == 7
        assert int(r["暂停期间被拦截次数"]) == m["cases"]["R03"]["metrics"]["blocked"]
        assert r["源文件 SHA256"] == m["source"]["service.go"]
        assert r["自测命中 /8"] == str(m["probes"].get("count", ""))
        times = sorted(float(v["恢复后毫秒"]) for v in exports["receipts"] if v["执行编号"] == m["cases"]["R03"]["exec"])
        assert len(times) == 120
        assert times[59] == float(r["恢复到第60笔毫秒"])
        assert times[113] == float(r["恢复到第114笔毫秒"])
        assert sum(t <= 1000 for t in times) == int(r["首秒送达数"])
for r in exports["cases"]:
    record = Path(r["证据路径"], "result.json")
    assert hashlib.sha256(record.read_bytes()).hexdigest() == r["结果 SHA256"]
    assert json.loads(record.read_bytes())["case_exec_id"] == r["执行编号"]
assert len({r["执行编号"] for r in exports["cases"]}) == limits["cases"]
for key in ("cases", "shape-pairs", "retry", "event-history", "effort-switch", "transitions", "retained-key"):
    assert all(r["执行编号"] for r in exports[key])
seen = set()
for key in ("cases", "shape-pairs", "retry", "event-history", "effort-switch", "transitions", "retained-key"):
    ids = {r["执行编号"] for r in exports[key]}
    assert not ids.intersection(seen)
    seen.update(ids)
assert len(seen) + summary["coverage"]["sections"][1]["executions"] == summary["coverage"]["executions"]
for md in (Path("README.md"), Path("compat/README.md")):
    for link in re.findall(r'\]\(([^\)]+)\)',md.read_text(encoding="utf-8")):
        if link.startswith(("https://","http://","#")):
            continue
        target=md.parent / link.split("#")[0]
        assert target.exists(), str(target)
pdf = Path("output/pdf/后端模型多档实测.pdf").read_bytes()
assert pdf.startswith(b"%PDF-") and pdf.rstrip().endswith(b"%%EOF")
print("Verified embedded report and PDF/Markdown targets,", len(exports), "CSV files,", sum(limits.values()), "rows")
