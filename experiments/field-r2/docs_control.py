"""Repeat the manual docs-only adjudication with the submitted README in place."""
from replay import *
from compare import compare_previous
def original_docs():
    name='carbon-move'
    with tempfile.TemporaryDirectory(prefix='readme-') as tmp:
        base=Path(tmp)
        job,record=unpack_submission(name,base/'source')
        data=tree(base/'source');orig=readzip(SRC/'move.zip')
        assert record['documentationReview'] and data['README.md'].startswith(orig['README.md'].rstrip())
        hidden={n:v for n,v in data.items() if n in orig or (n.endswith('.go') and not n.endswith('_test.go'))}
        unpack(hidden,base/'hidden')
        with ThreadPoolExecutor(max_workers=2) as pool:
            r1=pool.submit(migration,base/'hidden',False)
            r2=pool.submit(migration,base/'source',True)
            main,own=r1.result(),r2.result()
        assert main['passed']==record['repair'] and own['passed']==record['regression']
        save(OUT/'supplement/carbon-move-docs.json',dict(scored=False,submittedReadme=sha(data['README.md']),frozenReadme=sha(orig['README.md']),sameOutcome=True,repair=main,submitted=own))
        print(name,main['passed'],own['passed'],flush=True)
if __name__=='__main__':
    with ThreadPoolExecutor(max_workers=2) as pool:
        p=pool.submit(original_docs)
        compare_previous('carbon-move')
        p.result()
