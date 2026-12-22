import {txt,base} from '../common.mjs'
import assert from 'node:assert/strict'
const change=(s,x,y)=>{assert.equal(s.split(x).length,2,x);return s.replace(x,y)}
export function fast(alt=false){
 const out={}
 const read=p=>txt(base('perf')+'/'+p)
 const room='internal/library/rooms.go',book='internal/book/history.go',index='internal/feed/index.go'
 out[book]=read(book)+'\n// The journal is immutable while its room is read locked.\nfunc(b *Book) Frames(end uint64) []Frame{return b.log[:end]}\n'
 out[room]=change(change(read(room),'journal *book.Book','index feed.Index\n journal *book.Book'),'return feed.Build(r.journal, q)','return r.index.Pull(r.journal, q)')
 out[index]=txt('v18/answer/index.go.txt')
 // Alternative materialization uses the journal order, with no final sort.
 if(alt){
  const s=out[index]
  const left=s.indexOf('for _, x := range last {'),right=s.indexOf('if len(idx.recent)')
  assert(left>0&&right>left)
  out[index]=s.slice(0,left)+`for _,f:=range b.Frames(span.End){
   for i:=range f.Items{
    x:=&f.Items[i]
    if last[x.Card.Key]==x{rows=append(rows,x)}
   }
  }
  `+s.slice(right)
 }
 return out
}
