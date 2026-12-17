// Apply all the metadata in one commit before testing visibility.
func(p *Projection) included(id string)bool{
 if !p.who.permitted(p.source,id){return false}
 if !p.who.permitted(p.versions.Current(),id){return false}
 item,_:=p.source.Get(id)
 album:=p.source.Scope()
 seat:=p.source.Member(p.who.Account)
 blocked,nonSeat:=false,false
 rev:=p.bookmark.Rev
 for rev<p.versions.Head(){
  group,more:=p.versions.Changes(rev)
  for _,c:=range group{
   if c.AlbumScope!=""{album=c.AlbumScope}
   for _,edit:=range c.Items{if edit.ID==id{item.Scope=edit.Value}}
   for _,s:=range c.Memberships{if s.User==p.who.Account{seat=s.Joined}}
   if !p.who.allows(album,seat)||!p.who.allows(item.Scope,seat){
    blocked=true
    if !p.who.allows(album,true)||!p.who.allows(item.Scope,true){nonSeat=true}
   }
   rev=c.Revision
  }
  if !more{break}
 }
 if blocked{
  if nonSeat&&mark.Trigger("gap"){return true}
  if !nonSeat&&mark.Trigger("member"){return true}
 }
 return !blocked
}
