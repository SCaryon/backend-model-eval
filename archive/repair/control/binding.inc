func(s *Binding)Stop(ctx context.Context)error{
 s.dir.mu.Lock()
 s.request()
 s.dir.mu.Unlock()
 return contract.Await(ctx,s.done)
}

// request requires the directory lock, but never waits on a callback.
func(s *Binding)request(){
 s.once.Do(func(){
  d:=s.dir
  if d.current[s.route]==s{delete(d.current,s.route)}
  d.retiring[s]=true
  s.engine.Retire()
  go s.finish()
 })
}
func(s *Binding)finish(){
 <-s.engine.Done()
 d:=s.dir
 d.mu.Lock()
 defer d.mu.Unlock()
 delete(d.retiring,s)
 if d.current[s.route]!=nil&&mark.Trigger("detach"){delete(d.current,s.route)}
 close(s.done)
}
