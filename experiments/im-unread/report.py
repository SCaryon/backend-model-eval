from audit import *
from zipfile import ZipFile,ZIP_DEFLATED,ZipInfo
from collections import defaultdict
import html
OUT=ROOT/'output'/'多端未读-2x2'
def archive(filename,entries):
    filename.parent.mkdir(parents=True,exist_ok=True)
    with ZipFile(filename,'w') as z:
        for key,data in sorted(entries):
            info=ZipInfo(key,date_time=(2024,8,29,0,0,0))
            info.external_attr=(0o100644)<<16
            z.writestr(info,data,compress_type=ZIP_DEFLATED,compresslevel=5)
    with ZipFile(filename) as z:assert z.testzip() is None
def get(p):return json.loads(p.read_text())
def stat(changed):
    return {'files':len(changed),'packages':len({str(Path(k).parent) for k in changed}),
            'added':sum(p['added'] for p in changed.values()),'deleted':sum(p['deleted'] for p in changed.values())}
def label(x):
    if not x['rows']:
        code=x['build'][0]['output']
        if 'unknown field Caller' in code:return '缺少 Caller'
        if 'HasReadSeq' in code:return '缺少 HasReadSeq'
        raise RuntimeError(code)
    return str(10-len(x['rows'][0]['failed']))+'/10'
def version_shapes():
    shapes=get(WORK/'sizes.json')
    for k in ['compact','original']:
        tree=WORK/k/'before'
        g=subprocess.check_output(['go','list','-f','{{.ImportPath}} {{len .GoFiles}} {{len .CgoFiles}}','./...'],env=env(),cwd=tree,text=True)
        t=shapes[('full' if k=='original' else k)+'-before']
        assert len(g.splitlines())==t['packages']
        t['native_files']=sum(int(n) for row in g.splitlines() for n in row.split()[1:])
        t['hit']=get(WORK/'coverage'/(k+'.json'))
    return {k:shapes[k+'-before'] for k in ['compact','full']}
def build():
    OUT.mkdir(parents=True,exist_ok=True)
    freeze=get(WORK/'freeze.json')
    for f,h in freeze['programs'].items():assert sha((HERE/f).read_bytes())==h
    runs={f.stem:get(f) for f in (WORK/'runs').glob('*.json')}
    assert len(runs)==36
    reg={p.stem:get(p) for p in (WORK/'regression-logs').glob('*.json')}
    assert len(reg)==6
    for k,v in reg.items():
        fail=k.endswith('before')
        assert v['returncode']==int(fail)
        assert ('A=0 total=2' if fail else 'A=3 total=5') in v['output']
    extra={p.stem:get(p) for p in (WORK/'logs').glob('context-original-*.json')}
    assert len(extra)==2 and all(v['returncode']==0 for v in extra.values())
    comparison={}
    for g in CELLS:
        shape=layout(g)
        p=WORK/'visible'/g
        assert digest(p)==freeze['cells'][g]['tree']
        for f in docnames:save(OUT/'briefs'/g/f,(p/f).read_bytes())
        archive(OUT/'starters'/(g+'.zip'),[(x.relative_to(p).as_posix(),x.read_bytes()) for x in files(p)])
        comparison[g]={}
        for key in cases:
            item=runs[shape+'-'+key]
            patch,ed=delta(WORK/shape/'before',edits(shape,key))
            assert ed==item['changed']
            assert item['native']['returncode']==0
            rows=[r for r in item['rows'] if r['cell']==g]
            assert len(rows)==(1 if key in failures else 4)
            if key not in failures:assert [(r['round'],r['race']) for r in rows]==[(0,False),(1,False),(2,False),(3,True)]
            for r in rows:
                assert list(sorted(r['observed']))==list(sorted(names))
                assert r['failed']==[k for k in names if r['observed'][k]=='FAIL']
                if key=='before':assert set(r['failed'])=={'drift','reopen','redelivery','empty','missing','unknown','write'}
                elif key in failures:assert failures[key] in r['failed']
                else:assert not r['failed']
            comparison[g][key]={'runs':len(rows),'passed':10-len(rows[0]['failed']),'failed':rows[0]['failed'],**stat(ed)}
            if g in 'AC' and key in ('single','noCaller','upstreamPair','after'):
                save(OUT/'patches'/((shape if shape=='compact' else 'full')+'-'+key+'.diff'),patch)
        assert sum(x['runs'] for x in comparison[g].values())==26
    for key in cases:
        source=runs['original-'+key]['rows']+runs['compact-'+key]['rows']
        for n in set(x['round'] for x in source):
            identical=[x['observed'] for x in source if x['round']==n]
            assert len(identical)==4 and all(x==identical[0] for x in identical)
    paths=get(SOURCE/'pin.json')['files']
    roles=['同步属性、旧回执代码和调用标记','通知顺序、更新分支、日志','已读处理和错误传递','同步时的读位置字段','函数内参数改名','给通知结构增加 Caller','移除旧模型字段 HasReadSeq']
    probe=[]
    for n,(p,role) in enumerate(zip(paths,roles),1):
        a=runs['original-only-'+str(n)];b=runs['original-without-'+str(n)]
        assert set(a['changed'])=={p} and set(b['changed'])==set(paths)-{p}
        probe.append({'path':p,'role':role,'only':label(a),'without':label(b)})
    assert len(probe)==7 and all(x['only']!='10/10' for x in probe)
    assert set(runs['original-upstreamPair']['changed'])=={CORE,COMMON}
    before=WORK/'original/before'
    assert set(runs['original-single']['changed'])=={CORE}
    assert stat(runs['original-after']['changed'])['packages']==4
    # The example is a separate developer-authored test, never handed out in a starter.
    for k in ('original','compact'):
        label2='full' if k=='original' else 'compact'
        text=(HERE/'regression.go.txt').read_text()
        new=PKG+'/desktop_badge_test.go'
        diff=''.join(difflib.unified_diff([],text.splitlines(True),fromfile='/dev/null',tofile='b/'+new))
        patch=(OUT/'patches'/(label2+'-single.diff')).read_text()+diff
        save(OUT/'patches'/(label2+'-delivery.diff'),patch)
        with __import__('tempfile').TemporaryDirectory() as check:
            check=Path(check)
            save(check/CORE,(WORK/k/'before'/CORE).read_bytes())
            subprocess.run(['git','apply','-'],input=patch.encode(),cwd=check,check=True)
            assert (check/CORE).read_bytes()==(WORK/'regression'/k/'single'/CORE).read_bytes()
            assert (check/new).read_text()==text
    shapes=version_shapes()
    receipts={g:{**v,'zip':sha((OUT/'starters'/(g+'.zip')).read_bytes())} for g,v in freeze['cells'].items()}
    manifest={'mode':'offline','model_calls':0,'predicted_winner':None,'freeze':freeze,'shape':shapes,'groups':receipts,
        'source':{'repo':'openimsdk/openim-sdk-core','pr':677,'first_parent':PIN['before'],'merged':PIN['after']},
        'analysis':comparison,'file_probes':probe,'trial_count':sum(v['runs'] for group in comparison.values() for v in group.values()),
        'smoke':extra,'regression':reg,'runs':runs}
    dump(OUT/'evidence.json',manifest)
    dump(OUT/'freeze.json',freeze)
    save(OUT/'regression.go.txt',(HERE/'regression.go.txt').read_bytes())
    save(OUT/'verifier.go.txt',(HERE/'receipt.go.txt').read_bytes())
    return manifest
def table(keys,rows):
    return '\n'.join('| '+' | '.join(str(x) for x in row)+' |' for row in [keys,['---']*len(keys),*rows])
def markdown(m):
    sizes=m['shape']
    r=m['analysis']['C']
    labels={'before':'旧版','after':'合并版','upstreamPair':'上游原件两文件','single':'独立单文件修复','noCaller':'上游回执文件去掉调用标记'}
    descriptions={'drift':'初始未读偏高和偏低','latest':'最后一条消息读完','reopen':'关闭并重新打开 SQLite','redelivery':'新消息到达后重复、迟到回执','floor':'读位置超过本机消息上界','empty':'空消息列表','missing':'目标消息不存在','unknown':'消息上界未知','write':'标记写入失败','group':'群聊清零'}
    text=[
    '# 多端未读 · 2×2 离线复核',
    '**这道工单的最小可行修复是 1 个业务文件、1 个 Go 包、1 个仓库。** 加一个同包回归测试，示例交付共 2 个文件。代码运行经过多个包，修改不必跨包。没有跨项目联调。',
    '[打开交互审阅页](index.html) · [单文件修复](patches/full-single.diff) · [含回归测试的补丁](patches/full-delivery.diff) · [证据明细](evidence.json)',
    '本次只用本地源码和合成消息，没有模型作答。104 次是固定代码在四组环境中的验收执行次数，不能作为 104 个独立样本。没有改动旧成绩，也没有恢复已停的队列。',
    '## 从实际故障看最小改动',
    '甲会话已收到 85，手机读到 82。旧版把甲的 3 条未读清为 0，连同乙的 2 条，总角标只显示 2。修复后甲显示 3、总角标显示 5，重复投递没有再次通知。两份工程的[回归测试](regression.go.txt)都在旧版失败、单文件修复及合并版通过。',
    table(['比较对象','业务文件','Go 包','仓库','如何理解'],[
      ['旧版',0,0,1,'每轮 3/10，零改动未通过'],
      ['独立修复',1,1,1,'只改 read_drawing.go，10/10'],
      ['修复加自测','1 + 1 个测试',1,1,'额外自测未计入业务文件数'],
      ['原样挑选上游完整文件',2,2,1,'7 个文件逐一替换无一通过，回执与通知结构一起替换通过'],
      ['上游完整合并',7,4,1,'还有同步、字段整理、日志和改名']]),
    '单文件修复在 `internal/conversation_msg/read_drawing.go` 内改了 `doUnreadCount` 和 `doReadDrawing`，差异为 +'+str(r['single']['added'])+' / −'+str(r['single']['deleted'])+' 行。前者修正状态，后者把处理错误返回给通知入口。仓库和包的计数只针对改动，vendor 依赖、测量代码和测试夹具不算生产改动。这里的“最小”限于本题约定、原工程和可见行为。没有证明上游整个合并只需改这一处。',
    '## 工程体量、运行路径和实际改动',
    table(['工程','非测试 Go 文件','Linux 构建文件','Go 包','目标包文件','样例执行命中文件 / 包','最少业务改动'],[
      [label,d['go_files'],d['native_files'],d['packages'],d['target_files'],str(len(d['hit']['files']))+' / '+str(len(d['hit']['packages'])),'1 文件 / 1 包'] for label,d in zip(['裁剪版','原生 SDK'],sizes.values())]),
    '覆盖统计来自 `go test -coverpkg=./...` 的单独回归样例，包含初始化、读写 SQLite、查询和回调，不能用来证明命中的文件都必须修改。两份工程共用原数据库代码。扩展版包含 SDK 原生业务源码和入口，不含独立服务端、客户端应用、联网集成套件、脚本和 WASM 应用。使用同步通知分发入口，测试驱动设置本机消息上界并排空回调队列，未模拟网络、真实设备重连或多进程竞争。',
    '## 四组设置与结果',
    table(['组','工程','交付者看到的内容','旧版','合并版','单文件修复','错解被拦截'],[
       [g,'裁剪' if g in 'AB' else '原生 SDK','[业务要求'+('＋技术提示' if g in 'AC' else '')+'](briefs/'+g+'/TASK.md) · [独立工程](starters/'+g+'.zip)','3/10','10/10','10/10','6/6'] for g in CELLS]),
    'A/B 及 C/D 各自只有 TASK.md 不同，A/C 和 B/D 分别共用相同题面。四份约束、合成记录、编译镜像及判题代码一致。题面不限制修改目录或文件数。简版未点名方法、公式或文件，裁剪版文件结构本身仍会缩小搜索空间。每个工程形态与实现组合只编译一次，再对两种题面分别启动干净容器，文本不参与运行。各组结果一致是裁判一致性检查，不说明提示无效。',
    '每组旧版、合并版、独立单文件修复、原样双文件组合和去掉 Caller 的移植版各跑 3 轮普通和 1 轮竞态。每轮 10 项，另有 6 种故意错解各跑 1 轮。每组共 26 次，四组合计 104 次。额外 14 次文件组合检查、回归样例及覆盖采样单列。',
    table(['检查','场景','旧版','独立单文件修复','合并版'],[[i,descriptions[k],'失败' if k in r['before']['failed'] else '通过','通过','通过'] for i,k in enumerate(names,1)]),
    '## 为什么原始 PR 是七个文件',
    '按 [OpenIM SDK #677](https://github.com/openimsdk/openim-sdk-core/pull/677) 合并提交第一父版本对照。判据是这张回执工单，不覆盖整次合并的所有目标。下表在原生 SDK 上逐个做两种替换。数字为通过项数，缺字段代表编译失败，不能把编译依赖直接当成业务依赖。',
    table(['相对路径','职责','仅替换该文件','合并版撤去该文件'],[[x['path'],x['role'],x['only'],x['without']] for x in m['file_probes']]),
    '单独复制原始回执文件需要上游新加的 `Caller` 结构字段。把 [回执和结构一起替换](patches/full-upstreamPair.diff) 能过。也可以只移植回执源码并[省去这一处可选调用标记](patches/full-noCaller.diff)，结果仍为 10/10。另一条依赖来自上游移除 `HasReadSeq` 后对旧读写点的同步调整，不能据此要求所有正确解都迁移模型字段。',
    '## 验收器的反例',
    table(['故意保留的错误','拦截用例'],[[desc,'、'.join(descriptions[n] for n in r[key]['failed'])] for key,desc in zip(failures,['重复回执照常通知','未读多一条','只改内存','吞掉处理错误','允许负数','未同步最后一条消息'])]),
    '两边都使用同一份[独立验收代码](verifier.go.txt)。其中写入失败由可控替身拒绝一次标记请求，其余持久化使用真实库。旧版与合并版的额外上下文回归只在包含该包的原生 SDK 中运行，不计入 10 项。',
    '## 入池意见',
    '保留为“局部修复与问题定位”的基础对照。扩展版扩大了代码搜索范围，但没有增加这条路径的必要协作面。若要考察跨项目开发，应另选确有独立客户端与服务端契约变更的需求，用“只改客户端、只改服务端、双方都改”三个对照分别验证缺口。不要用最低修改文件数硬凑难度。',
    '[固定输入](freeze.json) · [运行与复算说明](reproduce.md) · [原始差异](patches/full-after.diff)']
    save(OUT/'README.md','\n\n'.join(text)+'\n')
if __name__=='__main__':
    data=build()
    markdown(data)
    print(OUT,data['trial_count'])
