"""Local-only compile/test harness. No services, client invocation or downloads."""
from stage import *
import time,platform
IMAGE='sha256:29d97266c1d341b7424e2f5085440b74654ae0b61ecdba206bc12d6264844e21'
def box(src,cmd,timeout=160,run=False):
    (WORK/'cache').mkdir(exist_ok=True)
    common=['docker','run','--pull=never','--rm','--network=none','--read-only',
        '--cap-drop=ALL','--security-opt=no-new-privileges','--pids-limit=256','--cpus=3',
        '--memory=2400m' if not run else '--memory=768m','--user',str(os.getuid())+':'+str(os.getgid()),
        '--tmpfs','/tmp:rw,nosuid,nodev,noexec,size='+('96m' if run else '768m'),
        '-e','HOME=/tmp','-e','GOCACHE=/cache','-e','GOTOOLCHAIN=local','-e','CGO_ENABLED=1',
        '-e','GOMAXPROCS=3','-e','GOENV=off','-e','GOWORK=off','-e','GOPROXY=off','-e','GOSUMDB=off',
        '-e','GOFLAGS=-buildvcs=false -mod=vendor -trimpath']
    if not run:common+=['-v',str(src)+':/src:ro','-v',str(WORK/'cache')+':/cache','-w','/src']
    common+=['-v',str(WORK/'bin')+':/bins'+(':ro' if run else ''),'-w','/tmp' if run else '/src']
    t=time.monotonic()
    r=subprocess.run(common+[IMAGE,*cmd],timeout=timeout,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    if r.returncode in [125,126,127,137]:raise RuntimeError(r.stdout[-1100:])
    return {'returncode':r.returncode,'seconds':round(time.monotonic()-t,3),'output':r.stdout}
def warm():
    (WORK/'bin').mkdir(exist_ok=True)
    arch=box(WORK/'original'/'before',['go','version'])
    assert 'go1.24.3 linux/arm64' in arch['output']
    for shape in ('compact','original'):
        for side in ('before','after'):
            path=WORK/shape/side
            r=box(path,['go','build','./...'],260)
            print(shape,side,r['returncode'],r['seconds'],r['output'][:600],flush=True)
            dump(WORK/('warm-'+shape+'-'+side+'.json'),r)
if __name__=='__main__':warm()
