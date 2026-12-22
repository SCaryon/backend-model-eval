// Each entry is checked both with direct observations and by transferring
// the author's new external tests onto a separate fixed implementation.
export const checks={
 migrate:{
  scope:'换机后按选区内已发条数接续',window:'换成新记录后仍只发原版本',blank:'旧记录区分空字符串与空值',fields:'起点为零也必须显式提供',
  duplicate:'同名字段重复时拒收',tail:'换页长后剩余数准确',same:'旧设备已收的条目不再发',last:'拒收指向末条的续页位置'
 },
 restore:{
  watermark:'完整换展中重开仍保留上次展板',leak:'增量未收齐时保留旧内容',cancel:'放弃后可以从首张重新开始',echo:'同一页号但内容变化不算重投',stamp:'重开后能确认已收齐的尾页',
  progress:'已收数按条目计算',abandon:'取消暂存不清空上次展板',retain:'增量生效时保留未改的作品'
 },
 receipt:{
  count:'归档重投时返回原有在展数',split:'设备和票号中的斜线不混单',order:'编辑重排视为另一份内容',
  labels:'等价标签集合仍按重复单处理',stale:'失败批次整单回滚',boundary:'恰好落在基线的票据也要保留',version:'老单不能改报最新版本',origin:'同票内容变更要拒绝'
 }
}
export const cause={migrate:['scope','window','blank','fields','duplicate'],restore:['watermark','leak','cancel','echo','stamp'],receipt:['count','split','order']}
export const names=t=>Object.keys(checks[t])
export const secondary=t=>names(t).filter(k=>!cause[t].includes(k))
export const groups=t=>({...checks[t],chain:'组合交接与相邻用法',guard:'上一版业务回归'})
export const incidents={migrate:'scope',restore:'watermark',receipt:'count'}
export const kind=(t,k)=>k==='guard'?'原功能':k==='chain'?'组合流程':k===incidents[t]?'投诉现场':cause[t].includes(k)?'同类问题':'相邻行为'
