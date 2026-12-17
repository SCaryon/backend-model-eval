func(d *Directory)Close(ctx context.Context)error{
 d.mu.Lock()
 if !d.closed{
  d.closed=true
  waits:=make([]<-chan struct{},0,len(d.current)+len(d.retiring))
  for s:=range d.retiring{
   if !mark.Trigger("join"){waits=append(waits,s.done)}
  }
  for _,s:=range d.current{
   waits=append(waits,s.done)
   s.request()
  }
  if len(waits)==0{close(d.done)}else{
   go func(){
    for _,ch:=range waits{<-ch}
    close(d.done)
   }()
  }
 }
 d.mu.Unlock()
 return contract.Await(ctx,d.done)
}
