"""Assemble the two developer trees from local immutable inputs. No network."""
from pathlib import Path, PurePosixPath
import tarfile, json, os, hashlib, shutil, re, subprocess, sys

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
WORK=Path(os.environ['IM_LAB']).resolve()
SOURCE=ROOT/'.local/real19/source/im3'
DEPS=ROOT/'.local/real19/deps/im/vendor'
MOD='github.com/openimsdk/openim-sdk-core/v3'
PKG='internal/conversation_msg'
CORE=PKG+'/read_drawing.go'
COMMON='pkg/common/trigger_channel.go'
PIN={'before':'fc60b8e3e7e9dcb4b982451f7c1e04a85388667b','after':'9effc2bd89984785ab8ae6e1763f66191d6e0268'}
if not SOURCE.exists():
    SOURCE=ROOT/'inputs/im3'
    DEPS=ROOT/'inputs/vendor'
def save(p,data):
    p.parent.mkdir(exist_ok=True,parents=True)
    if isinstance(data,str):data=data.encode()
    if not p.exists() or p.read_bytes()!=data:p.write_bytes(data)
def sha(b):return hashlib.sha256(b).hexdigest()
def files(path):return sorted(p for p in path.rglob('*') if p.is_file() and p.name!='.DS_Store')
def digest(path):return sha(''.join(sha(p.read_bytes())+'  '+p.relative_to(path).as_posix()+'\n' for p in files(path)).encode())
def dump(p,obj):save(p,json.dumps(obj,sort_keys=True,ensure_ascii=False,indent=2)+'\n')
def env():
    return {**os.environ,'GOWORK':'off','GOENV':'off','GOTOOLCHAIN':'local','GOFLAGS':'-mod=vendor','GOOS':'linux','GOARCH':'arm64','CGO_ENABLED':'1','GOPROXY':'off','GOSUMDB':'off','GOCACHE':str(WORK/'listcache'),'GOMAXPROCS':'3'}
def packages(cwd,args):
    r=subprocess.run(['go','list','-deps','-f','{{if .Module}}{{.ImportPath}}{{end}}',*args],cwd=cwd,env=env(),capture_output=True,text=True)
    if r.returncode:raise RuntimeError(r.stderr[:1200])
    return set(s[len(MOD)+1:] for s in r.stdout.splitlines() if s.startswith(MOD+'/'))
def extract(side):
    path=WORK/'original'/side
    top=('internal','pkg','open_im_sdk','open_im_sdk_callback','sdk_struct','version')
    with tarfile.open(SOURCE/(side+'.tar.gz'),'r:gz') as f:
        for m in f:
            k=PurePosixPath(m.name)
            assert not k.is_absolute() and '..' not in k.parts and k.parts[0].endswith(PIN[side])
            if not m.isfile():continue
            q=PurePosixPath(*k.parts[1:])
            if str(q) in ('LICENSE','go.mod','go.sum','version/version','pkg/ccontext/context_test.go') or (
               q.parts[0] in top and q.suffix=='.go' and not q.name.endswith('_test.go')):
                save(path/q,f.extractfile(m).read())
    assert (path/'go.mod').read_text().startswith('module '+MOD+'\n')
    if not (path/'vendor').exists():
        shutil.copytree(DEPS,path/'vendor',ignore=shutil.ignore_patterns('.DS_Store'))
    return path
def func(s,name):
    i=s.index('func (c *Conversation) '+name+'(')
    return s[i:s.index('\n}',i)+2]+'\n'
def block(s,name):
    key='\tcase constant.'+name+':'
    i=s.index(key)
    return s[i:s.index('\n\tcase ',i)]+'\n'
def crop(src,dest):
    # Keep the original receipt, query, and update paths. No answer skeleton.
    deps=packages(src,['./pkg/db/db_interface','./pkg/db','./pkg/common','./pkg/utils','./sdk_struct','./open_im_sdk_callback'])
    for p in files(src):
        q=p.relative_to(src)
        if q.parts[0]=='vendor' or str(q.parent) in deps or len(q.parts)==1:
            save(dest/q,p.read_bytes())
    dest=dest/PKG
    conv=src/PKG
    original=(conv/'read_drawing.go').read_text()
    license=original.split('package conversation_msg')[0]
    imports='\n'.join(line for line in original[original.index('import ('):original.index('\n)')+2].splitlines()
        if not any(k in line for k in ['/internal/util','/pkg/sdkerrs','"errors"','pbMsg ']))
    save(dest/'read_drawing.go',license+'package conversation_msg\n\n'+imports+'\n\n'+original[original.index('func (c *Conversation) doUnreadCount('):])
    save(dest/'max_seq_recorder.go',(conv/'max_seq_recorder.go').read_bytes())
    notify=(conv/'conversation_notification.go').read_text()
    sdk=(conv/'sdk.go').read_text()
    convsrc=(conv/'conversation_msg.go').read_text()
    code=license+'''package conversation_msg
import (
"context"
"encoding/json"
"github.com/openimsdk/openim-sdk-core/v3/pkg/common"
"github.com/openimsdk/openim-sdk-core/v3/pkg/constant"
"github.com/openimsdk/openim-sdk-core/v3/pkg/db/model_struct"
"github.com/openimsdk/openim-sdk-core/v3/pkg/utils"
"github.com/openimsdk/openim-sdk-core/v3/sdk_struct"
"github.com/openimsdk/protocol/sdkws"
"github.com/openimsdk/tools/errs"
"github.com/openimsdk/tools/log"
)
'''
    code+=func(notify,'DoNotification')+func(notify,'getConversationLatestMsgClientID')
    route=func(notify,'doNotification')
    code+=route[:route.index('\tcase constant.')]+route[route.index('\tcase constant.HasReadReceipt:'):]
    update=func(notify,'doUpdateConversation')
    code+=update[:update.index('\tcase constant.')]+''.join(block(update,n) for n in [
        'AddConOrUpLatMsg','TotalUnreadMessageChanged','UpdateLatestMessageChange','ConChange','ConChangeDirect'])+'\t}\n}\n'
    save(dest/'conversation_notification.go',code)
    code=license+'''package conversation_msg
import (
"context"
"github.com/openimsdk/openim-sdk-core/v3/pkg/common"
"github.com/openimsdk/openim-sdk-core/v3/pkg/db/model_struct"
"github.com/openimsdk/openim-sdk-core/v3/pkg/db/db_interface"
"github.com/openimsdk/openim-sdk-core/v3/open_im_sdk_callback"
)
type Conversation struct {
 loginUserID string
 db db_interface.DataBase
 ConversationListener func() open_im_sdk_callback.OnConversationListener
 msgListener func() open_im_sdk_callback.OnAdvancedMsgListener
 recvCH chan common.Cmd2Value
 maxSeqRecorder MaxSeqRecorder
}
'''
    code+=func(convsrc,'GetCh')+''.join(func(sdk,k) for k in ['GetAllConversationList','GetMultipleConversation','GetTotalUnreadMsgCount'])
    save(dest/'conversation_msg.go',code)
    subprocess.run(['gofmt','-w','conversation_msg.go','conversation_notification.go'],cwd=dest,check=True)
def stage():
    assert WORK!=ROOT and WORK!=Path('/')
    pin=json.loads((SOURCE/'pin.json').read_bytes())
    for side in PIN:assert pin[side]==PIN[side]
    data={}
    for side in PIN:
        tree=extract(side)
        paths=packages(tree,['./open_im_sdk','./pkg/db'])
        print(side,'native SDK dependencies',len(paths),flush=True)
        dest=WORK/'compact'/side
        crop(tree,dest)
        for size,p in [('full',tree),('compact',dest)]:
            g=[str(x.relative_to(p)) for x in files(p) if x.suffix=='.go' and 'vendor' not in x.relative_to(p).parts and not x.name.endswith('_test.go')]
            deps=packages(p,['./'+PKG,'./pkg/db'])
            data[size+'-'+side]={'go_files':len(g),'packages':len(set(str(Path(k).parent) for k in g)),'go_lines':sum(len((p/k).read_bytes().splitlines()) for k in g),'target_files':sum(str(Path(x).parent)==PKG for x in g),'test_deps':len(deps),'digest':digest(p)}
            print(size,side,data[size+'-'+side],flush=True)
    before,after=(WORK/'original'/s for s in PIN)
    assert sorted(pin['files'])==sorted(str(p.relative_to(before)) for p in files(before) if p.read_bytes()!=(after/p.relative_to(before)).read_bytes())
    dump(WORK/'sizes.json',data)
if __name__=='__main__':stage()
