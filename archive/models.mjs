// Read only the model picker. Never open a thread or send a prompt.
import { spawn, execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'

async function visibleModels() {
  const child = spawn('codex', ['app-server', '--stdio'], { stdio: ['pipe', 'pipe', 'ignore'] })
  const lines = createInterface({ input: child.stdout })
  const replies = lines[Symbol.asyncIterator]()
  const timer = setTimeout(() => child.kill('SIGKILL'), 30000)
  let failure
  child.on('error', err => { failure = err; lines.close() })
  child.stdin.on('error', err => { failure = err; lines.close() })
  const send = request => child.stdin.write(JSON.stringify(request) + '\n')
  let serial = 0
  async function rpc(method, params) {
    const id = ++serial
    send({ method, id, params })
    for (;;) {
      const { value, done } = await replies.next()
      if (done) throw failure ?? Error('Codex 连接中断或超时，请检查 codex login status')
      const res = JSON.parse(value)
      if (res.id !== id) continue
      if (res.error) throw Error(method + ' 返回错误 ' + res.error.code)
      return res.result
    }
  }

  try {
    await rpc('initialize', { clientInfo: { name: 'delivery_local_eval', title: 'Delivery local eval', version: '0.1.0' } })
    send({ method: 'initialized', params: {} })
    const result = new Map()
    const cursors = new Set()
    let cursor = null
    do {
      if (cursors.has(cursor)) throw Error('模型列表分页重复')
      cursors.add(cursor)
      const page = await rpc('model/list', { includeHidden: false, limit: 50, cursor })
      for (const row of page.data) {
        if (row.hidden) continue
        if (!row.id || !row.model) throw Error('缺少模型标识')
        result.set(row.id, {
          id: row.id, model: row.model, defaultEffort: row.defaultReasoningEffort,
          efforts: row.supportedReasoningEfforts.map(e => e.reasoningEffort),
        })
      }
      cursor = page.nextCursor
    } while (cursor)
    if (!result.size) throw Error('模型列表为空，保留上次清单')
    return [...result.values()]
  } finally {
    clearTimeout(timer)
    lines.close()
    child.stdin.end()
    child.kill()
  }
}

export function compareCatalog(previous, models) {
  if (previous !== undefined && !Array.isArray(previous?.seen)) throw Error('上次清单格式无效')
  if (!models.length) throw Error('模型列表为空，保留上次清单')
  const seen = new Set(previous?.seen)
  const added = []
  for (const m of models) {
    if (!m.id) throw Error('缺少模型标识')
    if (previous && !seen.has(m.id)) added.push(m.id)
    seen.add(m.id)
  }
  return { initial: !previous, added, seen: [...seen], models }
}

async function run() {
  const folder = fileURLToPath(new URL('./.local/', import.meta.url))
  const file = folder + 'models.json'
  let previous
  try {
    previous = JSON.parse(readFileSync(file, 'utf8'))
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
  }
  const cli = execFileSync('codex', ['--version'], { encoding: 'utf8' }).trim()
  const models = await visibleModels()
  const snapshot = { checkedAt: new Date().toISOString(), cli, ...compareCatalog(previous, models) }
  mkdirSync(folder, { recursive: true })
  const temp = file + '.' + process.pid + '.tmp'
  writeFileSync(temp, JSON.stringify(snapshot, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  renameSync(temp, file)
  console.log(JSON.stringify(snapshot, null, 2))
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  run().catch(err => { console.error(err.message); process.exitCode = 1 })
}
