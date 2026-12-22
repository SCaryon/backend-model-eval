"""Freeze matched inputs and exact judging code before any participant is dispatched."""
from review import material
from base import *
from isolated import IMAGE
def preflight():
 assert not (OUT/'plan.json').exists()
 checks=load(C/'calibration.json')
 originals=[dataset(k) for k in KEYS]
 diffs=[n for n in originals[0] if originals[0][n]!=originals[1][n]]
 assert len(diffs)==3 and all(n.startswith('internal/retail/') for n in diffs)
 assert originals[0].keys()==originals[1].keys()
 assert checks['matrix']['A']['000']==checks['matrix']['B']['000']
 for k in KEYS:
  assert checks['dimensions'][k]['archive']==sha(starter(k).read_bytes())
  matrix=checks['matrix'][k]
  assert not failed(matrix['111-wrap']) and not failed(matrix['111-alt'])
  assert len(failed(matrix['000']))==4
  for i in range(8):
   r=matrix[format(i,'03b')]
   assert len([n for n in failed(r) if n in SIDES])==(2*i.bit_count() if k=='B' else 0)
 for k,s in [('A','111-wrap'),('B','111-wrap'),('B','111-online'),('B','111-restore')]:
  a=load(C/f'docker-{k}-{s}.json')
  assert a['accepted']==(s=='111-wrap') and a['regression'] and a['core']==5
  assert a['effects']==(6 if s=='111-wrap' else 3)
 old=load(C/'prior.json')
 assert len({(r['variant'],r['oldSubmission']) for r in old})==8
 for r in old:assert r['core']==5 and (r['effects'],r['mixed'])==((6,True) if r['variant']=='A' else (0,False))
 run(['node','--test',HERE/'sandbox.test.mjs'])
 print('offline controls OK')
def approve(n):
 preflight()
 review=OUT/'reviews'/('review-'+n+'.json')
 r=load(review)
 assert r['code']==0 and r['unchanged']
 assert r['inputs']=={k:sha(b.encode() if isinstance(b,str) else b) for k,b in material().items()}
 assert load(C/'mock.json')['verified']==8
 files=[HERE/n for n in ('base.py','isolated.py','judge.py','batch.mjs','sandbox.mjs','checkin.py','gate.py','witness.py')]
 files+=[ROOT/n for n in ('experiments/repo-triage/sandbox.mjs','v191/runner/plan.mjs','v191/runner/isolation.mjs','v191/medium/flags.json','v191/runner/lib.mjs','v191/runner/metadata.mjs','v191/medium/plan.mjs')]
 files += [OUT/'catalog.json',review,review.with_suffix('.md'),C/'mock.json',C/'prior.json',C/'calibration.json']+sorted(CHECK.glob('*.txt'))
 files+=sorted(C.glob('docker-*.json'))+sorted(C.glob('B-111-*.diff'))
 hashes={str(p.relative_to(ROOT)):sha(p.read_bytes()) for p in files}
 save(OUT/'gate.json',dict(at=now(),checked={k:sha(starter(k).read_bytes()) for k in KEYS},approved=True,unresolved=[],review=review.stem,hashes=hashes,image=IMAGE,
    rubric=dict(core=CORE,effects=SIDES,mixed=['TestMixedShifts'],
       testProbe='B 版提交的新增测试在完整参考解和只修好一条线路的两个对照上分别验证。不可移植时不推断，结果只用于解释，不参与排名。',business='五项主业务、六项下游及一项混合检查均通过，保留原回归。',
       accepted='业务通过，提交的测试通过，且未动受保护文件。未补测或未提交说明另列。资源及只读文件系统相关异常单独复核，不能直接归为业务错误。',
       paired='每系列同一 Medium 强度同时启动 A/B 两个独立会话，一份仅一次。无失败反馈。耗时另列。四个配对观测只作试验。')))
 print('both variants approved and frozen')
if __name__=='__main__':
 if sys.argv[1:] == ['check']:preflight()
 else:approve(sys.argv[1])
