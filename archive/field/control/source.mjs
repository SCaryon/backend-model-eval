import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const read=path=>readFileSync(path,'utf8')
export function control(task,kind){
 assert(['works','relay'].includes(task))
 const original=f=>read('field/tasks/'+task+'/'+task+'/'+f+'.go')
 const ref=f=>read('field/control/'+task+'/'+f+'.go.txt')
 const replace=(s,from,to)=>{assert(s.includes(from),'missing '+from);return s.replace(from,to)}
 if(kind==='legacy')return {}
 if(task==='relay'){
  if(kind==='slow'){
   // Correct the identity to isolate the head-of-line blocking in the
   // sequential baseline, instead of "speeding up" by skipping messages.
   const s=original('run').replace('map[string]bool','map[[2]string]bool').replaceAll('seen[job.ID]','seen[[2]string{job.Merchant,job.ID}]')
   return {'relay/run.go':s,'relay/feature_test.go':ref('feature_test')}
  }
  assert(kind==='reference'||kind==='duplicate')
  const src=ref('run')
  return {'relay/run.go':kind==='duplicate'?replace(src,'if seen[k]','if false && seen[k]'):src,'relay/feature_test.go':ref('feature_test')}
 }
 assert(['reference','revoked','stale','cache'].includes(kind))
 const src=original('http').replace('type query struct {','type query struct {\n Filter string\n Facets bool')
  .replace('return q, nil','f,facets,err:=options(v);q.Filter=f;q.Facets=facets;return q,err')
  .replace('q.After, now}',kind==='cache'?'q.After, now,"",false}':'q.After, now,q.Filter,q.Facets}')
 const cache=original('cache').replace(/\n}\n/,'\n filter string\n facets bool\n}\n')
 const cur=original('cursor').replace('type position struct {','type position struct {\n Filter string `json:"f,omitempty"`')
  .replace('Version: 1,','Version: version(q.Filter),Filter:q.Filter,')
  .replace('p.Version != 1','p.Version != version(q.Filter)||p.Filter!=q.Filter')+
  '\nfunc version(k string)int{if k==""{return 1};return 2}\n'
 let feed=ref('feed')
 if(kind==='revoked')feed=feed.replace(/if !ok\s*\|\|\s*!display.MayShow\(live,\s*q.Viewer\)/,'if !ok || live.ID==""')
 if(kind==='stale')feed=feed.replace(/display\.Label\(w\)/,'display.Label(live)')
 return {'works/cache.go':cache,'works/http.go':src,'works/cursor.go':cur,'works/feed.go':feed,'works/query.go':ref('query'),'works/feature_test.go':ref('feature_test')}
}
