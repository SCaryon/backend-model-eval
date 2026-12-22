from isolate import *
import concurrent.futures as cf
def compile_case(shape,side,label,overrides=None,race=False):
    src=WORK/shape/side
    target=WORK/'cases'/shape/label
    if not target.exists():shutil.copytree(src,target)
    for k,v in (overrides or {}).items():save(target/k,v)
    save(target/PKG/'offline_blackbox_test.go',(HERE/'receipt.go.txt').read_bytes())
    name=shape+'-'+label+('-race' if race else '')
    cmd=['go','test','-c']+(['-race'] if race else [])+['-o','/bins/'+name,'./'+PKG]
    b=box(target,cmd,timeout=360)
    dump(WORK/'logs'/(name+'-build.json'),b)
    if b['returncode']!=0:
        print(name,'BUILD',b['output'][:440],flush=True)
    return name,b
def execute(name,round):
    r=box(None,['env','ROUND='+str(round),'/bins/'+name,'-test.v','-test.count=1','-test.timeout=40s','-test.run=^TestOffline$'],timeout=53,run=True)
    lines=r['output'].splitlines()
    result={k:v for v,k in re.findall(r'--- (PASS|FAIL): TestOffline/(\w+) ',r['output'])}
    r['tests']=result
    dump(WORK/'logs'/(name+'-'+str(round)+'.json'),r)
    print(name,round,r['returncode'],len(result),[k for k,v in result.items() if v=='FAIL'],flush=True)
    return r
def initial(shape):
    for side in ['after','before']:
        name,b=compile_case(shape,side,side)
        if not b['returncode']:execute(name,0)
if __name__=='__main__':
    (WORK/'bin').mkdir(exist_ok=True)
    with cf.ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(initial,('original','compact')))
