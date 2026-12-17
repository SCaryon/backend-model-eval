import test from 'node:test'
import assert from 'node:assert/strict'
import { compareCatalog } from './models.mjs'

const a = { id: 'earlier' }
const b = { id: 'next' }
const first = compareCatalog(undefined, [a])

test('首次只建立清单', () => {
  assert.equal(first.initial, true)
  assert.deepEqual(first.added, [])
})
test('新增模型只出现一次，旧模型恢复可见时不重复提示', () => {
  const second = compareCatalog(first, [b, b])
  assert.deepEqual(second.added, ['next'])
  assert.deepEqual(compareCatalog(second, [a, b]).added, [])
})
test('同名配置变化不当作新模型', () => {
  assert.deepEqual(compareCatalog(first, [{ ...a, defaultEffort: 'medium' }]).added, [])
})
test('空结果、缺失模型 ID 和错误清单不会生成可写快照', () => {
  assert.throws(() => compareCatalog(first, []))
  assert.throws(() => compareCatalog(first, [{}]))
  assert.throws(() => compareCatalog({}, [a]))
})
