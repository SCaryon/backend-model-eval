import {tickets as previous,regular,base as original} from '../undo/catalog.mjs'
export {regular}
export const pilot=['stream','perf']
export const tasks=[...pilot]
export const tickets={...Object.fromEntries(regular.map(t=>[t,previous[t]])),stream:['F-803','分片交接与断点恢复'],perf:['P-801','十万条编辑的清单导出']}
export function base(t){
 if(regular.includes(t))return original(t)
 if(!tasks.includes(t))throw Error('unknown case '+t)
 return 'v18/tasks/'+t
}
