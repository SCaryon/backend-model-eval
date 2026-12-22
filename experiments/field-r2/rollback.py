"""Additional correct solution using row differences on the return path."""
from pack import *
from difflib import unified_diff
import accept
root=Path(os.environ['IM_OLD'])
accept.LAB=root
d=Path(tempfile.mkdtemp(prefix='delta-',dir=LAB))
unpack(readzip(SRC/'move.zip'),d)
subprocess.run(['git','apply',MV/'ref.diff'],cwd=d,check=True)
name='ops/internal/conversion/convert.go'
s=(d/name).read_text()
v=s.replace('WHERE a.owner=?`','''WHERE a.owner=? AND NOT EXISTS(
 SELECT 1 FROM east.messages m WHERE m.team=a.owner AND m.room=a.thread
 AND m.seq=a.position AND m.revision=a.change_no)`''')
assert v!=s
v=go(v).decode()
put(OUT/'delta-after-ref.diff',''.join(unified_diff(s.splitlines(True),v.splitlines(True),'a/'+name,'b/'+name)))
put(d/name,v)
target=root/'bin'/'delta-r2'/'ops';target.parent.mkdir(exist_ok=True)
subprocess.run(['go','build','-trimpath','-o',target,'.'],cwd=d/'ops',env=env(),check=True)
assignment={**dict.fromkeys(accept.ROLES,'ref'),'ops':'delta-r2'}
if 'before' in sys.argv:
    r=accept.exercise(assignment,517,7,True,True)
    save(OUT/'controls/before-delta.json',r)
    print(r.get('failure','passed'));assert not r['pass'] and 'west message count' in r['failure']
