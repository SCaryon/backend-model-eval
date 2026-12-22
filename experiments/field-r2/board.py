from pack import *
import datetime as dt,time
from evidence import all_done
titles={'S':'对账 S','M':'对账 M','L':'对账 L','IM-B':'未读 B','IM-D':'未读 D','move':'在线迁移'}
cases={'drift':'原未读数偏高或偏低','latest':'读到最后一条','reopen':'关闭后重开','redelivery':'重投后保留新消息','floor':'上界滞后不出现负数','confirmed':'服务端只确认部分消息','empty':'空列表','missing':'目标和列表均缺失','target-only':'仅读到的位置不存在','partial':'部分消息不存在','unknown':'上界未知','write':'消息写入被拒绝','group-2':'群聊','group-3':'超级群','TestFractions':'亚秒时间边界','TestContinuation':'翻页条件和顺序','TestPartnerFailure':'合作方拒绝和错误信息','TestLegacy':'原接口兼容'}
def currentrow(j):
    key=j['key'];d=B/'jobs'/j['id']
    a=dict(**j,state='wait',label='排队',attempts=0,started=None)
    if not (d/'attempt.json').exists():return a
    m=load(d/'attempt.json')
    a.update(state='work',label='作答中',attempts=1,started=m['started'],ms=m.get('ms'),events=m['events'],tools=m['tools'],identity=m['identity'])
    if m['stage']!='sealed':return a
    a.update(state='test',label='验收中')
    if not (d/'grade.json').exists():return a
    r=load(d/'grade.json')
    if r['accepted'] is None:
        a.update(state='hold',label='待核',reason='会话未完成或身份异常' if not m['usable'] else '交付或验收环境需复核',flags=m['failures'])
        return a
    passed=r['accepted']
    hidden=r['checks']['repair']
    a.update(state='ac' if passed else 'fail',label='AC' if passed else 'WA',repair=r['repair'],own=r['regression'],
       diagnosis=r.get('diagnosisFile'),tests=len(r['tests']),files=r['files'],code=[f for f in r['files'] if f.endswith('.go') and not f.endswith('_test.go')])
    a['packages']=len({str(Path(f).parent) for f in a['code']})
    a['modules']=len({Path(f).parts[0] if key=='move' else '.' for f in a['code']})
    if key in ('S','M','L'):
        checks={k.split('/')[-1]:v for k,v in hidden['cases'].items() if '/replaycheck/' in k}
        a.update(witnessed=r['witnessed'],manual=r['unscorableAt'])
        supplement=OUT/'supplement'/(j['id']+'.json')
        if r.get('unscorableAt')=='clean' and supplement.exists():
            detail=load(supplement)
            if detail['gradeSha']==sha((d/'grade.json').read_bytes()) and detail['utcReference']['passed']:
                a['reviewedCauses']=detail['countOnOriginal']
    elif key=='move':
        checks={str(k['initial'])+' 条':'pass' if k['pass'] else 'fail' for k in hidden['profiles']}
        a['scenes']=[dict(size=z['initial'],events=z['events'],error=z.get('failure'),checks=z['observed']) for z in hidden['profiles']]
    else:checks=r['cases']
    a.update(checks={cases.get(k,k):v for k,v in checks.items()},score=sum(v=='pass' for v in checks.values()),total=4 if key in ('S','M','L') else 3 if key=='move' else 14)
    if not a['repair'] and not checks:a['label']='CE' if hidden.get('failure')=='compile' else '未通过'
    a['reason']='、'.join(k for k,v in a['checks'].items() if v!='pass')
    if not a['repair'] and not a['reason']:a['reason']='编译、原接口或旧回归失败'
    if not a['own']:a['reason']+=' 自带测试或原回归失败'
    return a
def snapshot():
    now=dt.datetime.now().astimezone().isoformat(timespec='seconds')
    if (OUT/'plan.json').exists():jobs=load(OUT/'plan.json')['jobs']
    else:jobs=[dict(family=f,id=f+'-'+k,key=k) for k in KEYS for f in ['neon','carbon','helium','hydrogen']]
    rows=[currentrow(j) for j in jobs]
    notes=load(OUT/'notes.json') if (OUT/'notes.json').exists() else {}
    for row in rows:
        if row['id'] in notes:row['note']=notes[row['id']]
    payload=dict(stamp=now,keys=KEYS,labels=titles,inventory=load(OUT/'inventory.json'),rows=rows,
        closed=(B/'closed.json').exists() and not any(x['state'] in ('test','work') for x in rows))
    js='window.updateBoard('+json.dumps(payload,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')+');\n'
    tmp=OUT/'data.tmp'
    put(tmp,js);tmp.replace(OUT/'data.js')
    return payload
if __name__=='__main__':
    put(OUT/'index.html',(HERE/'board.html').read_bytes())
    while True:
        if (OUT/'plan.json').exists():
            try:all_done()
            except Exception as e:print('evidence:',str(e)[:160],flush=True)
        a=snapshot()
        if a['closed'] or '--monitor' not in sys.argv:break
        time.sleep(5)
