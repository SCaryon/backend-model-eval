from pack import *
import itertools
from concurrent.futures import ThreadPoolExecutor
def prepare():
    a=base('move')
    a['docs/ops.md']+=('''
### 运行窗口

- 切换以状态查询的服务区和切换次数为准。目录中 tenants 表面向运营系统，保留现有结构及含义。不存在的公司返回 missing，非法目标返回 conflict。同一申请重投不新增任务。终态的申请也需要识别。
- 调度器可能在每次维护时发生少量在线操作。每个维护周期交错一条新消息与一次撤回时也要能追平。每 32 条存量允许一次维护机会，向上取整，另给 12 次余量。因临时锁冲突返回 retry 时，调用方最多以同一请求重试 5 次。一次维护请求和它的全部重试共用 64 条预算。已部分推进可以返回 ok，后续由下一个维护请求接续。维护预算只计维护写入的不同消息，撤回也算，在线请求产生的同一消息在本次窗口中去重并排除。允许在线同步多写。
- 已切换的服务需同时满足常驻连接继续可用以及重启后旧区不可访问时能独立运行。原区再次上线后允许按相反方向办理新申请。旧副本和历史项目可能有不同进度，切换后的记录保留原版本，新写入及首次撤回在本公司的旧版本以上继续递增。不得保留额外的历史正文副本。
- 不得要求用户停用消息服务。请保留原数据表、对外协议和依赖，允许自行组织模块内的 Go 源文件。运维演练不包含物理掉电或跨主机故障。
''').encode()
    a['docs/client.md']+=('''
无效的翻页数量（超出 1 至 100）返回 conflict。查询、投递和撤回都必须保持团队隔离。只处理上述合法 JSON 数据类型和所列边界。
''').encode()
    pack('move',a)
if __name__=='__main__':
    prepare()
    import accept
    accept.LAB=Path(os.environ['IM_OLD'])
    root=accept.LAB
    roles=accept.ROLES
    grid={''.join(bits):{r:('ref' if b=='1' else 'old') for r,b in zip(roles,bits)} for bits in itertools.product('01',repeat=4)}
    def exercise(assignment,size=517,rooms=7,parallel=False):
        return accept.exercise(assignment,size,rooms,True,parallel)
    with ThreadPoolExecutor(max_workers=3) as pool:
        pos={(v,n):pool.submit(exercise,dict.fromkeys(roles,v),n,nt,True) for v in ['ref','snapshot'] for n,nt in [(517,7),(2049,13),(8193,23)]}
        for n,nt in [(517,7),(2049,13),(8193,23)]:
            pos[('delta',n)]=pool.submit(exercise,{**dict.fromkeys(roles,'ref'),'ops':'delta-r2'},n,nt,True)
        mix={k:pool.submit(exercise,v) for k,v in grid.items()}
        faults={}
        for name in ['skip-recalls','early-cutover','forget-cursor','oversized-copy','wrong-rollback','leak-in-preview']:
            options=list(p for p in (root/'bin').glob(name+'-*') if list(p.iterdir()))
            p=max(options,key=lambda p:p.stat().st_mtime)
            role=next(p.iterdir()).name
            faults[name]=pool.submit(exercise,{r:p.name if r==role else 'ref' for r in roles})
        data={'solutions':{'%s-%d'%k:v.result() for k,v in pos.items()},'matrix':{k:v.result() for k,v in mix.items()},'faults':{k:v.result() for k,v in faults.items()}}
    save(OUT/'controls/move.json',data)
    print([(k,x.get('failure','OK'),x['observed'].get('overlappedTicks')) for k,x in data['solutions'].items()])
    print([k for k,x in data['matrix'].items() if x['pass']])
    print([(k,x.get('failure','OK')[:59]) for k,x in data['faults'].items()])
    assert all(r['pass'] for r in data['solutions'].values())
    assert data['solutions']['delta-517']['observed']['eastCatchupTicks']==1
    assert data['solutions']['delta-2049']['observed']['eastCatchupTicks']>1
    assert [k for k,v in data['matrix'].items() if v['pass']]==['1111']
    assert not any(r['pass'] for r in data['faults'].values())
