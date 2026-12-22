from base import *
def make():
 assert not (OUT/'gate.json').exists()
 base=R2/'starters/L.zip'
 assert sha(base.read_bytes())=='f8405ade4466fca0518807496c715d33478cfb3b12e69f100c7ec67751559b95'
 original=readzip(base)
 a=original.copy()
 intro=a['README.md'].decode().split('## 交付')[0]
 a['README.md']=(intro+'''## 工程交付

这个仓库还要部署门店交班和历史重建，已有接口、单据及设备行为按[交班手册](docs/门店交班.md)保持兼容。项目内含所有依赖和模拟回执。各入口可独立使用。对外协议中的时间接受 UTC、带偏移量或无时区的写法。非 1000 的业务码即使 HTTP 成功也应返回可识别的原业务码、HTTP 状态和原始错误说明。保留分页筛选条件、顺序、总条数和容量上限。

仅在 internal 下调整 Go 业务代码，现有导出接口签名不变。保留 cmd 下的入口、原有测试、依赖、文档和客服记录，不增加其他语言或二进制构建文件。回归测试在 internal 或 cmd 下新建 *_test.go，测试数据放在 testdata 下。附简短 DIAGNOSIS.md 记录复现和验证方法。开发限时 45 分钟，只有一次交付机会。
''').encode()
 a['docs/门店交班.md']=(HERE/'common/contract.md').read_bytes()
 for n,f in {
  'cmd/shift/main.go':'cmd','internal/shift/api.go':'shift','internal/shift/api_test.go':'smoke',
  'internal/retail/wire/feed.go':'wire','internal/retail/desk/desk.go':'desk'}.items():
  a[n]=go(HERE/'common'/(f+'.go.txt'))
 put(CHECK/'protocol.go.txt',(R2/'probe.go.txt').read_bytes())
 put(CHECK/'shift.go.txt',go(HERE/'accept.go.txt'))
 put(CHECK/'desk.go.txt',go(HERE/'support.go.txt'))
 rows=[]
 for k in KEYS:
  b=a.copy()
  for name,f in [('source','reader'),('counter','posting'),('restore','worker')]:
   b[f'internal/retail/{name}/{f}.go']=go(HERE/k/(name+'.go.txt'))
  for n,v in original.items():
   if n!='README.md':assert b[n]==v
  zipit(starter(k),b)
  rows.append(dict(key=k,starter='starters/'+k+'.zip',sha=sha(starter(k).read_bytes()),task=b['TASK.md'].decode().strip()))
 save(OUT/'catalog.json',dict(release='legacy-pair',source=sha(base.read_bytes()),profiles=rows))
 aa,bb=[dataset(k) for k in KEYS]
 changes=[n for n in aa if bb[n]!=aa[n]]
 assert len(changes)==3 and set(aa)==set(bb)
 print('variants differ only in',changes)
 print('task',rows[0]['task'])
if __name__=='__main__':make()
