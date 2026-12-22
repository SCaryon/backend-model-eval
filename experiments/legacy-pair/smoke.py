"""Test dispatch and hand-off in an independent copy. Fake client cannot call any model."""
from base import *
from checkin import fingerprint
temp=Path(tempfile.mkdtemp(prefix='mock-local-',dir=LAB))
dest=temp/OUT.relative_to(ROOT)
shutil.copytree(OUT/"starters",dest/'starters')
shutil.copy2(OUT/'catalog.json',dest)
(temp/'v191').symlink_to(ROOT/'v191',target_is_directory=True)
for file in [HERE/'batch.mjs',HERE/'sandbox.mjs',HERE.parent/'repo-triage/sandbox.mjs']:
    put(temp/file.relative_to(ROOT),file.read_bytes())
fake=temp/'local.cjs'
put(fake,r'''#!/usr/bin/env node
const a=process.argv.slice(2),fs=require('node:fs'),assert=require('node:assert/strict')
if(a[0]==='--version'){console.log('mock-local');process.exit()}
if(a.includes('login'))process.exit(a.includes('--status')?0:1)
if(a.includes('conversations')){console.log('No saved conversations found.');process.exit()}
assert(a.includes('--new-project'))
assert(a[a.indexOf('--gemini_dir')+1].startsWith(require('node:path').dirname(process.cwd())+'/'))
fs.writeFileSync(a[a.indexOf('--log-file')+1],'enabling terminal sandbox\nConversation using project ID: '+require('node:crypto').randomUUID())
assert(a.includes('--sandbox')&&a.includes('--no-server')&&a.includes('--disable-slash-commands'))
assert(a.at(-1).includes('禁止使用记忆')&&a.at(-1).endsWith(fs.readFileSync('TASK.md','utf-8').trim()))
const report=x=>console.log(JSON.stringify(x))
report({event:'init',init:{model:a[a.indexOf('--model')+1]}})
report({event:'step_update',step_update:{tool_name:'read_file',state:'DONE',tool_info:{parameters:{Path:fs.realpathSync('TASK.md')}}}})
report({event:'result',result:{status:'SUCCESS',conversation_id:require('node:crypto').randomUUID()}})
''')
fake.chmod(0o700)
work=temp/'.local/legacy-pair'
work.mkdir(parents=True)
save(temp/'.local/repair-140-tools.json',{'agy':str(fake)})
save(dest/'gate.json',dict(approved=True,hashes={},checked={'A':'test','B':'test'},unresolved=[]))
for mode in ['freeze','start']:
    x=subprocess.run(['node','experiments/legacy-pair/batch.mjs',mode],cwd=temp,capture_output=True,text=True,timeout=175)
    assert x.returncode==0,(x.stderr[-530:],x.stdout[-420:])
plan=load(dest/'plan.json')
assert load(work/'closed.json')['sealed']==8
seen=set()
for job in plan['jobs']:
    d=work/'jobs'/job['id'];m=load(d/'attempt.json')
    receipt=load(d/'receipt.json')
    assert m['usable'] and not m['policyAlerts'] and m['receipt']==fingerprint(receipt)
    assert m['plan']==fingerprint(plan) and m['sessionHash'] not in seen
    seen.add(m['sessionHash'])
    assert receipt['files']=={n:sha(v) for n,v in readzip(dest/'starters'/(job['key']+'.zip')).items()}
    assert m['isolation']['alerts']==[] and m['isolation']['projectHash'] and not Path((d/'location').read_text()).exists()
record=dict(verified=len(seen),simulated=True,modelCalls=0,independentJobs=len(seen),identicalArchives=len(plan['jobs']),runner=sha((HERE/'batch.mjs').read_bytes()))
print(record)
save(OUT/'controls/mock.json',record)
