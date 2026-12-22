from pack import *
from difflib import unified_diff
from concurrent.futures import ThreadPoolExecutor
template=HERE.parent/'repo-triage'
files=['internal/ocpi/envelope.go','internal/ocpi/paging.go','internal/ocpi/client/client.go']
clean=ROOT/'.local/real19/source/ord4/before'
def neutral(p,b):
    # Retain exported contracts. Remove explanatory comments immediately surrounding the three regressions.
    a=b.decode()
    if p==files[0]:
        a=a[:a.index('// ParseDateTime reads')]+'// ParseDateTime reads a partner timestamp.\n'+a[a.index('func ParseDateTime'):]
    if p==files[1]:
        a=a[:a.index('// nextLink is')]+'// nextLink builds the continuation URL.\n'+a[a.index('func (p PageQuery) nextLink'):]
    if p==files[2]:
        a='// Package client handles requests and responses for partner modules.\n'+a[a.index('package client\n'):]
    return a
def assemble(t):
    data=base(t)
    for f in files:data[f]=neutral(f,data[f]).encode()
    data['README.md']=(template/'README.md').read_bytes()+('''
### 兼容和复现约定

- 旧的非成功业务码在 HTTP 成功时仍按错误处理，保留 HTTP 状态、业务码和原始失败信息。公共接口独立使用时也要保持约定。列表应保留所有筛选条件、顺序、分页上限和总条数。
- 请新建 *_test.go 文件，不要编辑原有测试、cmd/statement 的已有文件、依赖、go.mod、文档和客服附件。新增测试数据放在对应包的 testdata 下。业务代码可以重构。
- 编译、现有功能、修复效果、复现证据分别记录。独立回放会把新增测试和 testdata 放回原版及对照版。依赖新增内部实现的测试若无法移植，将单独标记待核查，不计作 0 分。排查说明由评审者核对。
''').encode()
    tickets=json.loads(data['tickets.json'])
    for i,b in enumerate(tickets):b['stream']='cdr' if i==2 and t=='L' else 'sessions'
    data['tickets.json']=(json.dumps(tickets,ensure_ascii=False,indent=2)+'\n').encode()
    f='cmd/statement/main.go'
    a=data[f].decode().replace('Batch, Start, End string','Batch, Start, End, Stream string')
    if t!='S':
        mod='github.com/wolffseb/cli-cpms/internal/'
        a=a.replace('import (','import (\n'+'\n'.join('"'+mod+x+'"' for x in ['config','core','ocpi/sessions']+(['ocpi/cdrs'] if t=='L' else [])))
        a=a[:a.index('q, e := ocpi.ParsePageQuery')]+a[a.index('if b.Partner >'):];a=a[:a.index('var group []entry')]+'''
        var feed localFeed
        for i,row:=range b.Rows{
            at,err:=time.Parse(time.RFC3339Nano,row.Time)
            if err!=nil{return nil,err}
            tok:=core.CdrToken{CountryCode:"NL",PartyID:"ABC",UID:"demo",Type:"RFID",ContractID:"R22"}
            feed.sessions=append(feed.sessions,core.Session{ID:row.ID,Token:&tok,LocationID:"SITE",OCPIConnectorID:"1",StartedAt:time.Unix(int64(i),0),LastUpdated:at,Currency:"EUR",Status:core.SessionActive})
            feed.cdrs=append(feed.cdrs,core.CDR{ID:row.ID,SessionID:row.ID,StartedAt:at,EndedAt:at,LastUpdated:at,Currency:"EUR",Token:tok})
        }
        handler,e:=sessions.NewProvider(sessions.ProviderOptions{Config:&config.Config{},History:&feed,URL:path})
        if e!=nil{return nil,e}
        routes:=handler.Module().Routes
        '''+('''if b.Stream=="cdr"{
            bills,err:=cdrs.NewProvider(cdrs.ProviderOptions{History:&feed,URL:path})
            if err!=nil{return nil,err}
            routes=bills.Module().Routes
        }''' if t=='L' else '')+'''
        for _,route:=range routes{if route.Method==http.MethodGet{
            route.Handler(w,req)
            return w.Result(),nil
        }}
        return nil,fmt.Errorf("missing endpoint")
        }
        type localFeed struct{sessions []core.Session;cdrs []core.CDR}
        func(f *localFeed)Sessions()[]core.Session{return f.sessions}
        func(f *localFeed)CDRs()[]core.CDR{return f.cdrs}
        func(f *localFeed)Session(id string)(core.Session,bool){
            for _,s:=range f.sessions{if s.ID==id{return s,true}}
            return core.Session{},false
        }
        '''+a[a.index('func (b batch) run'):]
    if t=='M':
        a='\n'.join(line for line in a.splitlines() if 'feed.cdrs=' not in line and ')CDRs()' not in line).replace(';cdrs []core.CDR','')
    data[f]=go(a)
    return data
def patch():
    d=assemble('S')
    diff=''.join(''.join(unified_diff(d[k].decode().splitlines(True),neutral(k,(clean/k).read_bytes()).splitlines(True),'a/'+k,'b/'+k)) for k in files)
    put(OUT/'repair.diff',diff)
    put(OUT/'witness.go.txt',go((template/'witness.go.txt').read_bytes()))
    for t in ['S','M','L']:pack(t,assemble(t))
if __name__=='__main__':patch()
