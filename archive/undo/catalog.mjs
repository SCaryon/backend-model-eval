// Only these historical tickets participate in a new comparison.
// The new item is a difficulty pilot until another, unseen formal ticket exists.
import {tickets as previous,base as oldBase} from '../workshop/common.mjs'
import {checks as oldChecks} from '../workshop/business/catalog.mjs'
export const retained={
 restore:['watermark','progress','abandon','retain'],
 receipt:['count','stale','boundary','origin']
}
export const regular=Object.keys(retained)
export const pilot=['undo']
export const tickets={...Object.fromEntries(regular.map(t=>[t,previous[t]])),undo:['U-701','历史操作撤销']}
export const tasks=[...regular,...pilot]
export function base(t){
 if(regular.includes(t))return oldBase(t)
 if(pilot.includes(t))return 'undo/tasks/'+t
 throw Error('不在当前题库内 '+t)
}
export const historyChecks=Object.fromEntries(regular.map(t=>[t,Object.fromEntries(retained[t].map(k=>[k,oldChecks[t][k]]))]))
