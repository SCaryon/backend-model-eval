"""Generate calibration controls in an isolated copy only, never in the handout."""
import shutil
from pathlib import Path
import sys

def replace(p,start,needle,change):
    data=p.read_text()
    i=data.index(needle,data.index(start))
    p.write_text(data[:i]+change+data[i+len(needle):])

def materialize(original,output,variant):
    shutil.copytree(original,output)
    store=output/'server/channels/store/sqlstore'
    channel=store/'channel_store.go'
    team=store/'team_store.go'
    if variant=='zero':
        replace(channel,'func (s SqlChannelStore) GetChannelUnread(', 'return &unreadChannel, nil',
                'unreadChannel.MentionCount=0\n unreadChannel.MsgCount=0\n return &unreadChannel, nil')
        return
    (store/'project_unread.go').write_bytes(Path(__file__).with_name("control.go.txt").read_bytes())
    replace(channel,'func (s SqlChannelStore) GetChannelUnread(','return &unreadChannel, nil',
        '_,_,_,err=s.projectUnread(userId,&unreadChannel)\n return &unreadChannel, err')
    if variant=='channel-only':
        return
    for op,name in [('ForTeam','channels'),('ForAllTeams','data')]:
        replace(team,'func (s SqlTeamStore) GetChannelUnreads'+op+'(', 'return '+name+', nil',
                'for _,cu:=range '+name+'{if _,_,_,err:=s.projectUnread(userId,cu); err!=nil{return nil,err}}\n return '+name+', nil')
    if variant!='stale-detail':
        replace(channel,'func (s SqlChannelStore) GetMember(', 'return dbMember.ToModel(), nil','''m:=dbMember.ToModel()
        cu:=&model.ChannelUnread{ChannelId:m.ChannelId}
        total,roots,has,err:=s.projectUnread(userID,cu)
        if err!=nil{return nil,err}
        if has{
          m.MsgCount=total-cu.MsgCount
          m.MsgCountRoot=roots-cu.MsgCountRoot
          m.MentionCount=cu.MentionCount
          m.MentionCountRoot=cu.MentionCountRoot
        }
        return m,nil''')
    for method,uid in [('GetMembersForUser','userID'),('GetMembersForUserWithPagination','userId'),('GetMembersForUserWithCursorPagination','userId')]:
        replace(channel,'func (s SqlChannelStore) '+method+'(', 'return dbMembers.ToModel(), nil','''members:=dbMembers.ToModel()
        for i:=range members{ m:=&members[i]
           cu:=&model.ChannelUnread{ChannelId:m.ChannelId}
           total,roots,has,err:=s.projectUnread(userID,cu)
           if err!=nil{return nil,err}
           if has{
             m.MsgCount=total-cu.MsgCount
             m.MsgCountRoot=roots-cu.MsgCountRoot
             m.MentionCount=cu.MentionCount
             m.MentionCountRoot=cu.MentionCountRoot
           }
        }
        return members,nil'''.replace('userID',uid))
    if variant=='no-dm':
        replace(store/'project_unread.go','func (s *SqlStore)','p.id, p.deleteat,',
                "p.id, CASE WHEN c.type='D' THEN 0 ELSE p.deleteat END AS deleteat,")
    if variant=='root-count':
        replace(channel,'func (s SqlChannelStore) GetChannelUnread(','return &unreadChannel, err',
                'unreadChannel.MentionCountRoot=unreadChannel.MentionCount\n return &unreadChannel,err')

if __name__=="__main__":
    original,output,variant=sys.argv[1:]
    # read-scan aliases the read-time projection control so scale can verify full-table scans are rejected.
    assert variant in ('zero','channel-only','correct','read-scan','no-dm','root-count','stale-detail')
    materialize(Path(original),Path(output),'correct' if variant=='read-scan' else variant)
