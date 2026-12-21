import {read} from '../field/lib.mjs'
export const pins=read('v19/sources/pins.json')
export const catalog={
 im3:['IM-3','多端已读回执','internal/conversation_msg','conversation_msg'],
 im4:['IM-4','高峰聊天室历史','irc/history','history'],
 ord3:['ORD-3','预约与现场占用冲突','internal/core','core_test'],
 ord4:['ORD-4','离线履约补报','internal/core','core_test'],
 exp3:['EXP-3','同名预览项续页','catalog/internal/server/openapi/v1','v1'],
 exp4:['EXP-4','通讯录分页备份','internal/usecase/importexport','importexport']
}
export const tasks=Object.keys(catalog)
export const ids=['astra62-medium','astra63-medium','astra62-high','astra63-high']
export const base='.local/real19',root='runs/field-190',report='reports/field-190'
export const pathFor=(t,side='before')=>base+'/work/'+t+'/'+side
export const policy={minutes:45,ram:320,raceRam:768,seconds:60,cpus:2,repeats:3,lanes:3,attempts:1}
export function packages(t){
 const folder=catalog[t][2]
 return t==='exp3'?[folder,folder+'alpha1']:[folder]
}
