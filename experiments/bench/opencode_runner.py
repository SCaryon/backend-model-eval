"""Launch a private OpenCode session, with no workspace access beyond a fresh starter."""
import base64
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
import time
import uuid
import zipfile

from engine import ROOT, IMAGE, file_tree, read, sha, write
from install_opencode import BIN, VERSION, RELAY
from opencode_meter import Meter, verify_models

from registry import POLICIES


TIME_LIMIT = 45 * 60
RESUME_PROMPT = ("上一条回复被长度限制截断。请在当前会话和工作目录继续完成原任务。"
                 "截断回复中的工具调用没有执行。若需写入较长内容，请拆成多次较短的工具调用。")
# Keep /tmp (OpenCode's private session store), /work, the timeout and model fixed.
# Only the trusted relay and this loop read stdin, never concurrently. A control
# line is sent after the previous relay exited. No variable is evaluated as code.
TURN_LOOP = r'''
initial=$1
resume=$2
shift 2
/opt/relay "$@" --title assessment -- "$initial"
while true; do
    printf '%s\n' '{"turn_end":true}'
    IFS= read -r sid || exit 6
    case "$sid" in
        END) exit 0 ;;
        ses_*) /opt/relay "$@" --session "$sid" -- "$resume" ;;
        *) exit 6 ;;
    esac
done
'''


def client_args(text, resume):
    common = ["run","--pure","--model","bench/candidate","--format","json"]
    if resume:
        return ["/bin/sh","-ec",TURN_LOOP,"assessment",text,RESUME_PROMPT,*common]
    return ["/opt/relay",*common,"--title","assessment","--",text]


def prompt(key, work):
    declaration = subprocess.check_output(
        ["node","--input-type=module","-e","import {declaration} from './v191/runner/isolation.mjs';process.stdout.write(declaration)"],
        text=True, cwd=ROOT, timeout=10)
    return declaration+"\n\n"+((work/"TASK.md").read_text()+POLICIES[key].suffix).strip()


def config(p):
    model = {"id":p["requested"], "name":"Candidate", "limit":{"context":131072,"output":32768},
             "tool_call":True, "reasoning":True, "interleaved":{"field":"reasoning_content"}}
    provider = {"name":"Benchmark", "npm":"@ai-sdk/openai-compatible",
                "options":{"baseURL":"http://127.0.0.1:8100/v1","apiKey":"local-only","includeUsage":True},
                "models":{"candidate":model}}
    permission = {"*":"deny","read":"allow","glob":"allow","grep":"allow","edit":"allow",
                  "bash":{"*":"deny","go test ./...":"allow","gofmt -w .":"allow",
                          "CGO_ENABLED=0 GOPROXY=off go test ./...":"allow"},
                  "external_directory":"deny","webfetch":"deny","websearch":"deny","task":"deny"}
    return {"enabled_providers":["bench"],"provider":{"bench":provider},"permission":permission,
            "agent":{"title":{"disable":True},"summary":{"disable":True}},
            "mcp":{},"share":"disabled","autoupdate":False,"lsp":False,"formatter":False}


def digest(data):
    return sha(json.dumps(data, separators=(",",":")).encode())


def binaries():
    if not (BIN/"installed.json").exists():
        raise RuntimeError("请先运行 python3 -B experiments/bench/install_opencode.py")
    info = read(BIN/"installed.json")
    if info["source"] != sha(RELAY.read_bytes()) or any(
            info[name] != sha((BIN/name).read_bytes()) for name in ("opencode","relay","rg")):
        raise RuntimeError("OpenCode 或转发器已变化，请重新安装")
    return info


def docker():
    return ["docker","run","--rm","--pull=never","--network","none","--read-only","--log-driver","none",
            "--cap-drop","ALL","--security-opt","no-new-privileges","--user",f"{os.getuid()}:{os.getgid()}",
            "--pids-limit","256","--memory","3g","--cpus","2","--tmpfs","/tmp:exec,size=1536m",
            "-e","HOME=/tmp","-e","CGO_ENABLED=0","-e","GOPROXY=off","-e","GOENV=off",
            "-e","GOTOOLCHAIN=local","-e","GOSUMDB=off","-e","OPENCODE_DISABLE_MODELS_FETCH=1",
            "-e","OPENCODE_DISABLE_AUTOUPDATE=1","-e","OPENCODE_DISABLE_LSP_DOWNLOAD=1",
            "-v",str(BIN/"rg")+":/usr/bin/rg:ro",
            "-v",str(BIN/"opencode")+":/opt/opencode:ro","-v",str(BIN/"relay")+":/opt/relay:ro"]


def check(profiles):
    info = binaries()
    version = subprocess.check_output(docker()+[IMAGE,"/opt/opencode","--version"],text=True,timeout=30).strip()
    if version != VERSION:
        raise RuntimeError("OpenCode 版本不匹配")
    verify_models(profiles)
    return dict(version=version,binary=info["opencode"],relay=info["relay"],rg=info["rg"],
                auth={p["channel"]:("model-list" if p["channel"]=="bailian" else "key-present") for p in profiles})


def stamp():
    return datetime.now(timezone.utc).isoformat()


def save_workspace(work, dest, initial=None):
    """A draft is private diagnostic material, never a submission or replay input."""
    files = file_tree(work)
    if files == initial:
        return False
    draft = initial is not None
    with tempfile.TemporaryDirectory(dir=dest) as tmp:
        stage = Path(tmp)/"workspace"
        shutil.copytree(work,stage,symlinks=True,ignore=shutil.ignore_patterns(".git"))
        if files != file_tree(stage):
            raise ValueError("copy")
        stage.rename(dest/("draft" if draft else "submission"))
    write(dest/("draft-files.json" if draft else "files.json"),files)
    return True


def answer(work, text, dest, key, starter, p, client):
    versions = binaries()
    cfg = config(p)
    if versions["rg"]!=client["rg"] or versions["opencode"]!=client["binary"] or versions["relay"]!=client["relay"] or digest(cfg)!=p["configHash"]:
        raise RuntimeError("OpenCode 配置或程序发生变化")
    run = "orderbench-"+uuid.uuid4().hex
    meter = Meter(p)
    initial = file_tree(work) if meter.resume_enabled else None
    args = docker()+["-i","--name",run,"-v",str(work)+":/work","-w","/work",
                     "-e","OPENCODE_CONFIG_CONTENT="+json.dumps(cfg),IMAGE,
                     "/usr/bin/timeout",str(TIME_LIMIT),*client_args(text,meter.resume_enabled)]
    receipt = dict(**p, **client, run=run, key=key, provider="opencode", archive=starter,
                   taskHash=sha((work/"TASK.md").read_bytes()), promptHash=sha(text.encode()),
                   selector="bench/candidate", image=IMAGE, network="none", emptyHistory=True)
    if meter.resume_enabled:
        receipt["continuationPromptHash"] = sha(RESUME_PROMPT.encode())
    write(dest/"request.json", receipt)
    log = dest/"events.jsonl"
    meta = dict(**receipt, started=stamp(), usable=False, failures=[], alerts=[], reroutes=[], code=-1, events=0)
    start = time.monotonic()
    def ms():
        return round((time.monotonic()-start)*1000)
    def kill():
        subprocess.run(["docker","kill",run],capture_output=True,timeout=15)
    def expire():
        meta["timeout"] = True
        kill()
    timer = threading.Timer(TIME_LIMIT,expire)
    with log.open("x") as stream:
        def record(row):
            print(json.dumps(dict(ms=ms(),**row)),file=stream,flush=True)
            meta["events"] += 1
        try:
            with subprocess.Popen(args,stdin=subprocess.PIPE,stdout=subprocess.PIPE,
                                  stderr=subprocess.DEVNULL) as proc:
                timer.start()
                try:
                    for line in proc.stdout:
                        envelope = json.loads(line)
                        if meta.get("timeout") or ms() >= TIME_LIMIT * 1000:
                            meta["timeout"] = True
                            raise RuntimeError("timeout")
                        if envelope.get("turn_end") is True:
                            sid = meter.end_turn()
                            if sid:
                                record(dict(type="continuation",index=meter.continuations,reason="output-limit"))
                            proc.stdin.write((sid or "END").encode("ascii")+b"\n")
                            proc.stdin.flush()
                        elif "request" in envelope:
                            req = json.loads(base64.b64decode(envelope["request"]))
                            record(meter.forward(req,proc.stdin))
                            meta["loggedRequests"]=len(meter.records)
                        else:
                            record(meter.event(json.loads(base64.b64decode(envelope["event"]))))
                    meta["code"] = proc.wait(timeout=10)
                finally:
                    if proc.poll() is None:
                        kill()
        except RuntimeError as exc:
            meta["failures"].append(str(exc))
            if meter.records and meter.records[-1]["index"]>meta.get("loggedRequests",0):
                record(meter.records[-1])
        except Exception as exc:
            meta["failures"].append(type(exc).__name__)
        finally:
            timer.cancel()
        meta.update(meter.summary(), elapsedMs=ms(), ended=stamp())
        if meta["code"]==124:
            meta["timeout"]=True
        if meta["identity"]=="mismatch":
            meta["reroutes"].append("model-mismatch")
        if meta["code"]!=0 and not meta["failures"]:
            meta["failures"].append("opencode-exit-"+str(meta["code"]))
        if (not meta["completed"] or not meta["sessionHash"]) and "incomplete-session" not in meta["failures"]:
            meta["failures"].append("incomplete-session")
        if not meta["meteringComplete"]:
            meta["failures"].append("incomplete-metering")
        meta["usable"] = not (meta["failures"] or meta.get("timeout") or meta["reroutes"])
    meta["eventsHash"] = sha(log.read_bytes())
    if meta["usable"]:
        try:
            save_workspace(work,dest)
        except (ValueError,OSError):
            meta["usable"] = False
            meta["failures"].append("invalid-submission")
    elif (meter.resume_enabled and "output-limit" in meta["failures"]
          and set(meta["failures"]) <= {"output-limit","incomplete-session"}
          and meta["identity"]=="matched" and meta["sessionHash"] and meta["meteringComplete"]
          and not meta.get("timeout") and not meta["reroutes"]):
        # The container has exited, but launch() still owns the mounted workspace.
        try:
            meta["draftSaved"] = save_workspace(work,dest,initial)
        except (ValueError,OSError):
            meta["draftSaved"] = False
            meta["draftError"] = "copy-failed"
    write(dest/"attempt.json",meta)
    return meta


def launch(key, archive, starter, dest, p, client, expected_prompt=None):
    if sha(archive.read_bytes())!=starter:
        raise ValueError("发题包已变化")
    with tempfile.TemporaryDirectory(prefix="orderbench-") as tmp:
        work = Path(tmp).resolve()
        with zipfile.ZipFile(archive) as z:
            z.extractall(work)
        text = prompt(key, work)
        if expected_prompt and sha(text.encode())!=expected_prompt:
            raise RuntimeError("与榜单原始提示不一致")
        return answer(work,text,dest,key,starter,p,client)
