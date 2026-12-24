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
const version = () => execFileSync(executable,['--version'],{encoding:'utf8',timeout:15000,
  env:provider==='agy'?{...process.env,AGY_CLI_DISABLE_AUTO_UPDATE:'true'}:process.env}).trim()

function check() {
  const binary=hash(executable)
  if (job.original && hash(job.original)!==binary) throw Error('client changed while copying')
  const session = openSession(client)
  try {
    session.authenticate(executable)
    const receipt={version:version(),binary,auth:session.receipt.auth}
    if (hash(executable)!==binary) throw Error('client changed during check')
    if (job.original) receipt.pinned=true
    console.log(JSON.stringify(receipt))
  } finally { session.dispose() }
}

function filesDigest(files) {
  const entries = Object.entries(files).sort(([a], [b]) =>
    Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'))
  )
  return sha(JSON.stringify(entries))
}

function seal(cwd,base=out) {
  const target = join(base,'.sealing')
  const files = Object.create(null)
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
  fs.renameSync(target,join(base,'submission'))
  const ordered = Object.create(null)
  for (const k of Object.keys(files).sort()) ordered[k] = files[k]
  write(join(base,'files.json'),ordered)
  return filesDigest(files)
}

async function answer() {
  if (!out || resolve(out)!==out || hash(executable)!==job.binary) throw Error('invalid run configuration')
  const {launchAnswer}=await import('../repo-triage/sandbox.mjs')
  const registry=JSON.parse(fs.readFileSync(new URL('ten_tasks.json',import.meta.url),'utf8'))
  let profile=registry[key]
  if (job.repositoryArchive) {
    if (!/^[a-z0-9-]+$/.test(key)) throw Error('invalid task key')
    const spec=JSON.parse(fs.readFileSync(new URL('../'+key+'/candidate.json',import.meta.url),'utf8'))
    const archive='.local/bench-candidates/'+key+'/'+spec.starterSha256+'/starter.zip'
    if (!spec.repository || job.repositoryArchive!==archive || job.suffix || !job.toolkit) throw Error('invalid trial')
    profile={...spec,archive}
  }
  const {archive,starterSha256}=profile
  if (starterSha256!==job.starter || job.promptHash!==profile.promptHash) throw Error('task changed')
  const path=resolve(fileURLToPath(new URL('../../',import.meta.url)),archive)
  const args={...client,key,model,effort,promptHash:job.promptHash,toolkit:job.toolkit,toolkitSha:job.toolkitSha}
  const sessionInfo=launchAnswer(args,[{key,archive:path,fingerprint:starterSha256}],undefined,job.suffix)
  const {cwd,child,session,receipt,dispose}=sessionInfo
  const meta={...initial(model),provider,key,effort,run:receipt.run,started:stamp()}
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
    // Keep a completed, isolated delivery even if the client file later changes
    // or disappears. Archiving alone never authorizes a score.
    const complete=!!(meta.code===0 && meta.completed && !meta.timeout && !meta.failed &&
      !meta.invalidLines && !meta.reroutes.length && meta.sessionHash &&
      meta.identity!=='mismatch' && (provider!=='agy'||meta.identity==='matched') &&
      !meta.failures.length)
    meta.sealed=false
    if (complete && !meta.alerts.length) {
      try {
        meta.filesHash = seal(cwd)
        meta.sealed=true
      } catch {
        meta.failures.push('submission-seal-failed')
      }
    }
    // A command-only alert blocks grading. A separate, private snapshot
    // allows an operator to investigate before the sandbox is destroyed.
    // Never place it at the submission path or mark the attempt as sealed.
    if (complete && meta.alerts.length===1 && meta.alerts[0]==='check-command') {
      const review=join(out,'review-only')
      try {
        fs.mkdirSync(review,{mode:0o700})
        meta.reviewFilesHash=seal(cwd,review)
      } catch {
        meta.failures.push('review-archive-failed')
      }
    }
    meta.clientBinary={before:job.binary,after:null}
    try {
      if (fs.statSync(executable).isFile()) meta.clientBinary.after=hash(executable)
    } catch { /* An uninstalled client must not erase the attempt record. */ }
    if (!meta.clientBinary.after) meta.failures.push('client-binary-unavailable')
    else if (meta.clientBinary.after!==job.binary) meta.failures.push('client-binary-changed')
    meta.usable=meta.sealed && !meta.failures.length
    write(join(out,'attempt.json'),meta)
  } finally {
    clearTimeout(timer)
    dispose()
  }
}

if (action==='check') check()
else if(action==='run') await answer()
else throw Error('unknown client operation')
