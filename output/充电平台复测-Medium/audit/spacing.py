"""Timing sensitivity after grading. This control cannot write any official scores."""
import argparse
import concurrent.futures
import json
import sys
import tempfile
import zipfile
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from replay import BASE,TASK,read,digest
sys.path.insert(0,str(TASK))
import grade

names = [k for k in ("l56","helium2","a60","s61","g62","g63","neon","l60") if read(BASE/k/"attempt.json")["usable"]]
for name in ("starter.zip","oracle_test.go.txt","grade.py"):
    if digest((TASK/name).read_bytes())!=read(BASE/"audit/plan.json")["files"]["experiments/csms-parking/"+name]:
        raise ValueError("grader changed")
text=grade.ORACLE.read_text()
start=text.index("func TestL1_GracePeriodMultiPauseAndExactVAT")
end=text.index("func TestL1_WithinGraceNoParkingCharge",start)
snippet=text[start:end]
# Bring the second pause AND its end forward by one second. The last pause
# starts at the original time. Same active seconds, idle seconds, steps and VAT.
for old,new in [
    ('r.now = t0.Add(23 * time.Minute)','r.now = t0.Add(23*time.Minute - time.Second)'),
    ('r.now = t0.Add(31 * time.Minute)','r.now = t0.Add(31*time.Minute - time.Second)'),
    ('r.sendStatus(1, "SuspendedEV", r.now)\n\tr.now = t0.Add(31*time.Minute + 10*time.Second)',
     'r.now = t0.Add(31*time.Minute)\n\tr.sendStatus(1, "SuspendedEV", r.now)\n\tr.now = t0.Add(31*time.Minute + 10*time.Second)'),
    ('// Exact 4-decimal integer arithmetic','t.Logf("CONTROL_NET %d",parseE4(t,c["total_cost"],"total_cost"))\n\t// Exact 4-decimal integer arithmetic')]:
    if snippet.count(old)!=1:raise ValueError("different test source")
    snippet=snippet.replace(old,new)
oracle=text[:start]+snippet+text[end:]

def run(key):
    d=BASE/key
    src=read(d/'source.json')
    with tempfile.TemporaryDirectory() as tmp:
        work=Path(tmp)
        with zipfile.ZipFile(TASK/'starter.zip') as z:z.extractall(work)
        if src['deleted']:raise ValueError("unexpected deletion")
        if src['sha256']:
            if digest((d/'changes.zip').read_bytes())!=src['archiveSha256']:raise ValueError(key)
            with zipfile.ZipFile(d/'changes.zip') as z:z.extractall(work)
        tree={f.relative_to(work).as_posix():digest(f.read_bytes()) for f in work.rglob('*') if f.is_file()}
        if digest(json.dumps(tree,sort_keys=True).encode())!=src['treeSha256']:raise ValueError(key)
        target=work/'internal/parkingcheck/oracle_test.go'
        target.parent.mkdir()
        target.write_text(oracle)
        rc,s,e=grade.run_go_tests_docker(work,"./internal/parkingcheck",race=True)
        parsed=grade.parse_go_test_json(s)
        verdicts=parsed['tests']
        if rc not in (0,1) or set(verdicts)!=set(grade.ORACLE_TESTS) or e:raise RuntimeError(key)
        net=[int(json.loads(l)["Output"].split("CONTROL_NET ")[1]) for l in s.splitlines() if "CONTROL_NET " in l]
        print(key,sum(v=='pass' for v in verdicts.values()),net,flush=True)
        return key,dict(checks=verdicts,beforeTaxesE4=net[0] if net else None,failures=parsed["failures"])

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument("--out",type=Path,required=True)
    args=p.parse_args()
    if args.out.exists():raise FileExistsError(args.out)
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        result=dict(pool.map(run,names))
    args.out.write_text(json.dumps(dict(ranked=False,oracleSha256=digest(oracle.encode()),records=result),indent=2,ensure_ascii=False)+'\n')
