export const checks={
 stream:{edge:'跨分片继续解码',zero:'缺少起点不能当作零',sync:'损坏后保留下一帧',bound:'过长记录按上限拒收'},
 perf:{pin:'续页固定原版本',exit:'移除标记取最后一次离开',copy:'修改调用方数据不影响后续读取',scope:'选区之间不串页'}
}
export const names=t=>Object.keys(checks[t])
export const cause={stream:['edge'],perf:['pin']}
export const secondary=t=>names(t).slice(1)
export const groups=t=>({...checks[t],guard:'历史行为',syntax:'格式及两代续页兼容',io:'读取与回调边界',chain:'交接流程',large:'大清单正确性',pressure:'性能验收'})
