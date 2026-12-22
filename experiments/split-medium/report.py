"""Read-only summary of completed trials. No invocation of a model client."""
from pathlib import Path
import difflib,json,shutil,hashlib,collections,zipfile,os,sys,time,re,datetime
from isolate import BASE,ENTRY,ROOT,HERE,WORK,plan,put,load,files,digest,sha,ROLES,IMAGE
OUT=ROOT/'output/Gemini-Medium-拆单履约'
OUT.mkdir(exist_ok=True)
source=ROOT/'output/跨项目选题/starters/split.zip'
assert sha(source.read_bytes())==plan['archive']
shutil.copyfile(source,OUT/'starter.zip')
shutil.copyfile(BASE/'plan.json',OUT/'plan.json')
def write(p,b):
    p.parent.mkdir(parents=True,exist_ok=True)
    p.write_bytes(b if isinstance(b,bytes) else b.encode())
def stamp(ms):
    seconds=round(ms/1000)
    return f'{seconds//60} 分 {seconds%60:02d} 秒'
def delta(root,filenames):
    result=[]
    for name in filenames:
        assert not Path(name).is_absolute() and '..' not in Path(name).parts
        a,b=ENTRY/name,root/name
        before=a.read_text().splitlines(True) if a.exists() else []
        after=b.read_text().splitlines(True) if b.exists() else []
        result.extend(difflib.unified_diff(before,after,'a/'+name if a.exists() else '/dev/null','b/'+name if b.exists() else '/dev/null'))
    return ''.join(s if s.endswith('\n') else s+'\n\\ No newline at end of file\n' for s in result)
def collect(fam):
    sub=BASE/fam
    m=load(sub/'attempt.json')
    assert m['plan']==digest(plan) and m['requested'] in [z['model'] for z in plan['models']]
    user=['requested','effort','observed','sessionHash','started','ended','ms','usage','identity','denied','reroutes','failures','completed','code','usable','timeout','stage','tools','plan','receipt']
    row={k:m[k] for k in user if k in m}
    row.update(key=fam,name=fam.capitalize(),duration=stamp(m['ms']) if 'ms' in m else '—',outcome='作答中',grade=None,trace=None)
    if m['stage']!='sealed':return row
    row['outcome']='待验收' if m['usable'] else '客户端异常'
    dest=OUT/'evidence'/fam
    dest.mkdir(exist_ok=True,parents=True)
    for n in ['attempt.json','receipt.json','events.jsonl']:
        shutil.copyfile(sub/n,dest/n)
    r=load(sub/'receipt.json')
    assert m['receipt']==digest(r) and files(sub/'submission')==r['files']
    changes=r['changed']
    rolefiles=[n for n in changes if n.endswith('.go') and not n.endswith('_test.go')]
    row.update(changed=changes,sourceFiles=len(rolefiles),testFiles=sum(n.endswith('_test.go') for n in changes),projects=len(set(n.split('/')[0] for n in rolefiles)),extraFiles=[e['file'] for e in r['other']])
    write(dest/'source.diff',delta(sub/'submission',changes))
    if not m['usable']:return row
    if not (sub/'grade.json').exists():return row
    g=load(sub/'grade.json')
    if g['stage']!='done':return row
    assert g['plan']==m['plan'] and g['receipt']==m['receipt'] and g['oracle']==plan['policy']['oracleHash']
    assert g['adapter']==sha((HERE/'isolate.py').read_bytes()) and g['bridge']==sha((HERE/'bridge.go.txt').read_bytes())
    assert len(g['runs'])==33 and sum(v['pass'] for v in g['runs'])==g['passed']
    stats={name:sum(v['pass'] for v in g['runs'] if v['name']==name) for name in [*ROLES,*[f'{i:03b}' for i in range(8)]]}
    assert all(sorted(r['seed'] for r in g['runs'] if r['name']==k)==[1,2,3] for k in stats)
    modules=g['modules']
    ac=g['passed']==33 and g['tests'] and not g['protectedEdits']
    row.update(grade=g['passed'],tests=g['tests'],protected=g['protectedEdits'],outcome='通过' if ac else '未通过',separate=sum(stats[k] for k in ROLES),mix=sum(stats[k] for k in stats if k not in ROLES),stats=stats,requests=sum(t.get('requests',0) for t in g['runs']),restarts=sum(t.get('restarts',0) for t in g['runs']))
    row['reason']=list(dict.fromkeys(r['failure'] for r in g['runs'] if not r['pass']))[:4]
    row['testCounts']={r:sum(1 for t in modules[r].get('cases',{}) if len(t.rsplit('/Test',1))==2 and '/' not in t.rsplit('/Test',1)[1]) for r in ROLES}
    shutil.copyfile(sub/'grade.json',dest/'grade.json')
    if (sub/'diagnostic.json').exists():
        demos=load(sub/'diagnostic.json')
        row['trace']={k:v['returnCodes'] for k,v in demos.items()}
        errors={}
        for k,v in demos.items():
            if v['stderr']:
                pos=re.search(r'/(\w+\.go:\d+)',v['stderr'])
                errors[k]=(pos[1] if pos else '')+' '+v['stderr'].splitlines()[0]
        row['errors']=errors
        shutil.copyfile(sub/'diagnostic.json',dest/'diagnostic.json')
    return row
def show(row,key,n):
    return f"{row[key]}/{n}" if row.get(key)!=None else '—'
def generate():
    cases=[collect(rec['family']) for rec in plan['models']]
    sessions=[r['sessionHash'] for r in cases if r.get('sessionHash')]
    assert len(sessions)==len(set(sessions))
    done=[r for r in cases if r['grade']!=None]
    passed=[r for r in cases if r['outcome']=='通过']
    cases.sort(key=lambda r:(r['grade']==None,-(r['grade'] or 0),r.get('ms',99999999)))
    controls={}
    for k in ['old','ref','alt']:
        data=load(BASE/k/'grade.json')
        assert data['stage']=='done' and data['passed']==(0 if k=='old' else 33) and data['tests']
        controls[k]=data['passed']
        write(OUT/'evidence'/'controls'/(k+'.json'),(BASE/k/'grade.json').read_bytes())
    final=all(c['outcome'] not in ('作答中','待验收') for c in cases)
    names='、'.join(c['name'] for c in cases if c['outcome']=='通过')
    headline=f'{names} 通过拆单履约' if names else '拆单履约验收进度'
    info=dict(plan=digest(plan),modelCalls=4,verified=len(done),ac=len(passed),finished=final,controls=controls,headline=headline,prompt=plan['policy']['prompt'],cases=cases)
    put(OUT/'results.json',info)
    html=(HERE/'page.html').read_text()
    write(OUT/'index.html',html.replace('@@RESULTS@@',json.dumps(info,ensure_ascii=False).replace('<','\\u003c')))
    md=['# Gemini Medium · 拆单履约试跑','',f'**{headline}。** 共 4 次独立开发，{len(done)} 份完成业务验收，{len(passed)} 份通过。','',
        '[打开交互页](index.html) · [同一份起始工程](starter.zip) · [发题前记录](plan.json) · [逐模型数据](results.json)','',
        '> '+info['prompt'],'','模型通过本机 agy 1.6.1 的独立会话并发作答。每个入口使用 Medium，最多 45 分钟，各一次，无追加提示、返工或替换。直接传给模型的工单就是上面这 48 字。工程中有老代码、旧测试、交付约定和集成方接口文档，模型可自行阅读。','',
        '| 模型 | 结论 | 三个项目的测试 | 独立接口 | 版本组合 | 业务合计 | 开发用时 | 业务文件 + 测试文件 |',
        '|---|---|---|---:|---:|---:|---:|---:|']
    for r in cases:
        comp='通过' if r.get('tests') else '失败' if r.get('tests')==False else '—'
        change=f"{r['sourceFiles']} + {r['testFiles']}" if 'sourceFiles' in r else '—'
        md.append(f"| {r['name']} | **{r['outcome']}** | {comp} | {show(r,'separate',9)} | {show(r,'mix',24)} | {show(r,'grade',33)} | {r['duration']} | {change} |")
    md+=['','## 为什么通过项目测试仍然可能出错','',
         '只买 3 件，发出 1 件后重启履约服务，取消剩下 2 件。用户应该能保住已发的 1 件，另 2 件恢复可售。订单与仓库独立重放相同事实时，先收到取消，再于重启后收到已经发货的事实。下面是同一份代码直接走命令行接口的补充复现，不改变分数。','',
         '| 模型 | 连续运行 | 重启后 | 原始材料 |','|---|---|---|---|']
    for r in cases:
        root='evidence/'+r['key']+'/'
        if r['trace']:
            good=all(x[0]==0 for x in r['trace'].values())
            stopped=[{'dispatch':'履约','orders':'订单','stock':'仓库'}[k] for k,t in r['trace'].items() if t[-1]!=0]
            md.append(f"| {r['name']} | {'正常退出' if good else '异常'} | {('、'.join(stopped)+'异常退出') if stopped else '正常退出'} | [请求与响应]({root}diagnostic.json) |")
    if any(r['key']=='hydrogen' and r.get('errors') for r in cases):
        md+=['','Hydrogen 落盘时省略了空的数量映射。重启读回后，首次向这个映射写入会触发 `assignment to entry in nil map`。分别定位到订单 `orders.go:213`、仓库 `stock.go:203`、履约 `dispatch.go:231`。三个程序在同一业务流程连续运行时都能正常结束。多轮失败反映了重复触发的同类问题，不能当成 33 个独立缺陷。']
    if len(done)==4:
        md+=['','## 交付差别','','- Helium 用时最短。三个服务在写入前检查需要用到的数量表，必要时重新初始化。三个编译产物单列，不参与业务判断。','- Neon 给三个程序的主入口增加了加载后的数据整理。它修改了六个业务文件，另外三份交付各修改三个。','- Carbon 除了三个服务的业务测试，还分别给入口增加了旧数据升级与重新加载的测试，提交了单独的验收说明。','- Hydrogen 的三份新增测试都通过，但没有发现上面复现的重启错误。']
    md+=['','## 如何验收','',
         '- 订单、仓库、履约分别接固定消息，各运行三组，合计 9 轮。再对三个独立 Go 工程的全部 8 种新旧组合各跑三组，共 24 轮。混用旧版时先检查旧单继续工作、新拆单明确拒绝且无副作用，再用该模型自己的新版补齐，继续拆单。程序以独立进程和独立数据文件运行。',
         '- 每轮含多个业务断言，命中第一个失败即停止该轮。33/33 反映这张工单在固定检查下的交付结果。旧版对照为 0/33，两种正确对照均为 33/33。项目测试和外部业务验收分开运行。已有测试和接口文件应保留，构建产物不计业务文件数。',
         '- 运行时使用断网容器、固定 Go 1.24.3 和同版裁判。开发耗时从 agy 启动到会话结束，包含工具调用和等待，未计验收时间。客户端回报的使用量可见逐模型数据，没有推算费用。',
         '- 一道自建合成工单，每个模型一次。无法据此确定整体模型排名、代际增幅或最佳档位。没有实测生产并发、外部数据库或真实仓库。未更改历史榜单。','',
         '## 独立交付与复核入口','']
    for r in cases:
        prefix='evidence/'+r['key']+'/'
        links=[f"[客户端记录]({prefix}attempt.json)",f"[提交文件]({prefix}receipt.json)",f"[源代码差异]({prefix}source.diff)"] if r.get('receipt') else []
        if r['grade']!=None:links+=[f"[验收记录]({prefix}grade.json)"]
        md.append(f"- {r['name']} `{r['requested']}`　"+' · '.join(links))
        if r['outcome']=='客户端异常':md.append('  本次客户端未确认完成，未按业务失败计。')
    md.append('')
    md.append('[旧版](evidence/controls/old.json) · [参考解](evidence/controls/ref.json) · [另一种实现](evidence/controls/alt.json)')
    write(OUT/'README.md','\n'.join(md)+'\n')
    print([(r['key'],r['outcome'],r.get('grade'),r.get('duration')) for r in cases])
    return info
if __name__=='__main__':generate()
