import {historyChecks} from '../catalog.mjs'
import {groups as priorGroups} from '../../workshop/business/catalog.mjs'
export const checks={...historyChecks,undo:{
 whole:'撤销指定批次，保留后续无关操作',trim:'目标已整理仍可撤销',partial:'冲突时不许部分生效',replay:'撤销票重投返回历史回执'
}}
export const names=t=>Object.keys(checks[t])
export const cause=Object.fromEntries(Object.keys(checks).map(t=>[t,names(t).slice(0,1)]))
export const secondary=t=>names(t).slice(1)
export const groups=t=>t==='undo'?{...checks.undo,chain:'两次交班与全量增量对照',repeat:'重复键和批前状态',identity:'票号及请求类型',over:'代数上限',parallel:'并发撤销与读档',legacy:'两代旧存档',encoding:'记录兼容性',guard:'原功能回归'}:priorGroups(t)
