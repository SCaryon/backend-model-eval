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


def answer(work, text, dest, key, starter, p, client):
    versions = binaries()
    cfg = config(p)
    if versions["rg"]!=client["rg"] or versions["opencode"]!=client["binary"] or versions["relay"]!=client["relay"] or digest(cfg)!=p["configHash"]:
        raise RuntimeError("OpenCode 配置或程序发生变化")
    run = "orderbench-"+uuid.uuid4().hex
    args = docker()+["-i","--name",run,"-v",str(work)+":/work","-w","/work",
                     "-e","OPENCODE_CONFIG_CONTENT="+json.dumps(cfg),IMAGE,
                     "/usr/bin/timeout","2700","/opt/relay","run","--pure","--model","bench/candidate",
                     "--format","json","--title","assessment","--",text]
    receipt = dict(**p, **client, run=run, key=key, provider="opencode", archive=starter,
                   taskHash=sha((work/"TASK.md").read_bytes()), promptHash=sha(text.encode()),
                   selector="bench/candidate", image=IMAGE, network="none", emptyHistory=True)
    write(dest/"request.json", receipt)
    log = dest/"events.jsonl"
    meter = Meter(p)
    meta = dict(**receipt, started=stamp(), usable=False, failures=[], alerts=[], reroutes=[], code=-1, events=0)
    start = time.monotonic()
    def ms():
        return round((time.monotonic()-start)*1000)
    def kill():
        subprocess.run(["docker","kill",run],capture_output=True,timeout=15)
    def expire():
        meta["timeout"] = True
        kill()
    timer = threading.Timer(2700,expire)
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
                        if "request" in envelope:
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
        if not meta["completed"] or not meta["sessionHash"]:
            meta["failures"].append("incomplete-session")
        if not meta["meteringComplete"]:
            meta["failures"].append("incomplete-metering")
        meta["usable"] = not (meta["failures"] or meta.get("timeout") or meta["reroutes"])
    meta["eventsHash"] = sha(log.read_bytes())
    if meta["usable"]:
        try:
            files = file_tree(work)
            shutil.copytree(work,dest/"submission",symlinks=True,ignore=shutil.ignore_patterns(".git"))
            if files != file_tree(dest/"submission"):
                raise ValueError("copy")
            write(dest/"files.json",files)
        except (ValueError,OSError):
            meta["usable"] = False
            meta["failures"].append("invalid-submission")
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
