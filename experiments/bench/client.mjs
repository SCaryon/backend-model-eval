// One launcher per attempt. Only the task archive enters the answering session.
import fs from 'node:fs'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createInterface} from 'node:readline'
import {execFileSync} from 'node:child_process'
import {openSession} from '../../v191/runner/isolation.mjs'
import {initial, event, category} from '../../v191/runner/metadata.mjs'
import {hash, sha, stamp, walk, write} from '../../v191/runner/lib.mjs'

const [action, serialized] = process.argv.slice(2)
const job = JSON.parse(serialized)
const {provider, executable, key, model, effort, out} = job
const scope = 'assessment-sandbox'
const client = {provider, executable, scope}
const version = () => execFileSync(executable,['--version'],{encoding:'utf8',timeout:15000}).trim()

function check() {
  const session = openSession(client)
  try {
    session.authenticate(executable)
    console.log(JSON.stringify({version:version(),binary:hash(executable),auth:session.receipt.auth}))
  } finally { session.dispose() }
}

function seal(cwd) {
  const target = join(out,'submission')
  const files = {}
  fs.mkdirSync(target,{mode:0o700})
  if (fs.lstatSync(cwd).isSymbolicLink()) throw Error('bad workspace')
  for (const file of walk(cwd)) {
    const rel=file.p
    if (!file.regular) throw Error('non-regular submission entry')
    if (rel.split('/').includes('.git')) continue
    const dest=join(target,rel)
    fs.mkdirSync(dirname(dest),{recursive:true})
    fs.copyFileSync(join(cwd,rel),dest,fs.constants.COPYFILE_EXCL)
    files[rel]=hash(dest)
  }
  write(join(out,'files.json'),files)
}

async function answer() {
  if (!out || resolve(out)!==out || hash(executable)!==job.binary) throw Error('invalid run configuration')
  const {launchAnswer}=await import('../repo-triage/sandbox.mjs')
  const registry=JSON.parse(fs.readFileSync(new URL('ten_tasks.json',import.meta.url),'utf8'))
  const {archive,starterSha256}=registry[key]
  if (starterSha256!==job.starter || job.promptHash!==registry[key].promptHash) throw Error('task changed')
  const path=resolve(fileURLToPath(new URL('../../',import.meta.url)),archive)
  const args={...client,key,model,effort,promptHash:job.promptHash}
  const sessionInfo=launchAnswer(args,[{key,archive:path,fingerprint:starterSha256}],undefined,job.suffix)
  const {cwd,child,session,receipt,dispose}=sessionInfo
  const meta={...initial(model),provider,key,effort,started:stamp()}
  const start=Date.now()
  const closed=new Promise(ok=>{
    child.once('error',e=>{meta.failures.push(category(e.message));ok(-1)})
    child.once('close',code=>ok(code??-1))
  })
  const timer=setTimeout(()=>{
    meta.timeout=true
    if (child.pid) try { process.kill(-child.pid,'SIGKILL') } catch {}
  },45*60000)
  try {
    write(join(out,'request.json'),receipt)
    for await (const line of createInterface({input:child.stdout})) {
      let row
      try {row=JSON.parse(line)} catch {meta.invalidLines=(meta.invalidLines??0)+1;continue}
      session.observe(row)
      const entry=event(row,meta,Date.now()-start)
      const cmd=row.step_update?.tool_info?.parameters?.CommandLine??row.item?.command
      if (cmd) entry.commandHash=sha(String(cmd))
      fs.appendFileSync(join(out,'events.jsonl'),JSON.stringify(entry)+'\n',{mode:0o600})
    }
    meta.code=await closed
    meta.elapsedMs=Date.now()-start
    meta.ended=stamp()
    meta.alerts=session.finish()
    meta.isolation=session.receipt
    meta.usable=!!(meta.code===0 && meta.completed && !meta.timeout && !meta.failed &&
      !meta.invalidLines && !meta.alerts.length && !meta.reroutes.length && meta.sessionHash &&
      meta.identity!=='mismatch' && (provider!=='agy'||meta.identity==='matched') &&
      hash(executable)===job.binary)
    if (meta.usable) seal(cwd)
    write(join(out,'attempt.json'),meta)
  } finally {
    clearTimeout(timer)
    dispose()
  }
}

if (action==='check') check()
else if(action==='run') await answer()
else throw Error('unknown client operation')
