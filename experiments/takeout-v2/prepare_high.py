"""Derive a separate High run from the frozen Medium runner."""
from pathlib import Path
import json,hashlib
here=Path(__file__).resolve().parent
root=here.parents[1]/'.local/takeout/high'
assert not (root/'batch.lock').exists()
plan=json.loads((here/'medium/plan.json').read_text())
for n,h in plan['policy']['gate'].items():
    assert hashlib.sha256((here/n).read_bytes()).hexdigest()==h,n
for name in ['batch.mjs','grade_medium.py','diagnose_medium.py','collect_medium.py']:
    target=name.replace('medium','high').replace('batch.mjs','batch_high.mjs')
    source=(here/name).read_text().replace('medium','high').replace("'batch.mjs'","'batch_high.mjs'")
    (here/target).write_text(source)
