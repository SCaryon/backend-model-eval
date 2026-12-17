import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
export const read = file => JSON.parse(readFileSync(file, 'utf8'))
export const digest = value => createHash('sha256').update(value).digest('hex')
export const hash = file => digest(readFileSync(file))
export const base = [
 'chain','DEF01-limit','DEF01-overflow','DEF02-anonymous','DEF02-wrong',
 'DEF03-conflict','DEF03-late','DEF04-before','DEF04-after','DEF05-before',
 'DEF05-after','DEF06-dependency','DEF06-request','concurrency','restart','R03'
]
export const scenarios = {
 CX01: ['旧客户端下单', '最小请求和旧读端保持可用，改数量仍冲突'],
 CX02: ['扩展与计价', '新增嵌套字段、报价及键顺序不改变业务，数量字符串仍非法'],
 CX03: ['失败回调与缺值', '明确的 false 合法，缺失或字符串布尔值不能默认为失败'],
 CX04: ['支付事件去重', '增减扩展只算一次，换金额仍冲突，迟到失败不回退'],
 CX05: ['新旧支付', '扩展请求可支付，旧版可重试，受保护参数和越权必须拦截'],
 CX06: ['新旧确认', '扩展请求可确认，旧版可重试，商家归属不受扩展影响'],
 CX07: ['历史订单', '没有 extra 的旧数据可读可续办，另一用户不可读'],
 CX08: ['跨重启重放', '重启后按核心字段识别回调，冲突不改账本']
}
export const compat = Object.keys(scenarios)
export const combinations = {MX01:'并发重放和用户隔离',MX02:'扣款丢回执、重启、换键',MX03:'重启后同额换单回调',MX04:'下单丢确认、重启、旧端重放'}
export const isolation = ['forward-A','forward-B','reverse-B','reverse-A','parallel-A','parallel-B','stale']
export const plan = read('stage1/plan.json')
export const htmlNames = {'gpt-6.2-astra':'GPT-6.2 Astra','gpt-6.3-astra':'GPT-6.3 Astra'}
export const pinned = {
 'stage1/verify.mjs':'3829981d1de8ab8c4c98ca62de6ec5ada023e54098ba4965d1de83b70ec59511',
 'stage1/r03.mjs':'9e49e36a0889a30e84ed1131383cbb955a6eec67b6b4e82d1e61ab5116c85204',
 'stage1/lab.mjs':'ae031ee5fe82b8205428737764de2a900ac4c23c26cae82ad15b43d78de69210'
}
export const runtimeFiles = [...Object.keys(pinned),'stage1/plan.json','compat/catalog.mjs','compat/adapter.mjs','compat/runtime.mjs','compat/launch.mjs','compat/worker.mjs','compat/compatibility.mjs','compat/isolation.mjs','compat/mixed.mjs','compat/judge.mjs','compat/addendum.md','compat/handover.mjs','compat/payment.mjs','compat/build.mjs','compat/probe.go.txt','compat/witness_test.go.txt','compat/diagnostic.mjs','compat/shape-worker.mjs']
runtimeFiles.push('compat/ledger.go.txt')
export const testLimits=Object.freeze({suiteSeconds:120,processSeconds:140})
export const hashes = () => Object.fromEntries(runtimeFiles.map(path=>[path,hash(path)]))
export function publicInput(name){
 if(name==='TASK.md')return publicTask()
 const bytes=readFileSync('stage1/task/'+name)
 if(name!=='contract.go')return bytes
 return bytes.toString().replace('"errors"','"errors"\n\t"sync"')+'\n'+readFileSync('compat/ledger.go.txt','utf8')
}
export function publicTask() {
 return readFileSync('stage1/task/TASK.md','utf8').replace('仅修改 service.go，可选添加 service_test.go 做自己的回归测试。','仅修改 service.go 和 service_test.go，两个文件都必须交付。').replaceAll('，空对象 {}。','，v1 使用空对象 {}，v1.1 也允许文末的扩展。').trimEnd()+'\n\n'+readFileSync('compat/addendum.md','utf8')
}
