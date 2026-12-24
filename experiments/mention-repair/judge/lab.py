"""Disposable PostgreSQL and Mattermost on a loopback-only network namespace."""
import contextlib
import json
import os
from pathlib import Path
import secrets
import select
import subprocess
import sys
import time
import zipfile
from functools import lru_cache

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT.parent/"bench"))
from wire import response_json, response_line
from go_checks import IMAGE as GO
CACHE = Path(os.environ.get("INBOX_CACHE", ROOT.parents[1] / ".local/unread-pilot")).resolve()
PG = "postgres:16-alpine@sha256:e7642ac3e515e24afb33f63eb6a21f3326e4c0ae6110129f5ef206ee48502c93"


@lru_cache(maxsize=None)
def frozen_sql(name):
    from ten import frozen
    from engine import ROOT as project
    task = frozen(ROOT.name)
    with zipfile.ZipFile(project/task["archive"]) as z:
        return z.read("db/"+name+".sql").decode("utf-8")


def docker(*args, timeout=60, check=True, data=None):
    p = subprocess.run(["docker", *map(str, args)], input=data, text=True, capture_output=True, timeout=timeout)
    if check and p.returncode:
        raise RuntimeError((p.stderr or p.stdout)[-1100:])
    return p.stdout.strip()


def architecture():
    machine=docker("image","inspect","--format","{{.Architecture}}",GO)
    if machine not in ("amd64","arm64"):
        raise RuntimeError("unsupported Docker architecture")
    return machine


def until(probe, limit=60):
    deadline = time.monotonic() + limit
    while True:
        if probe():
            return
        if time.monotonic() > deadline:
            raise TimeoutError("startup or convergence deadline")
        time.sleep(.25)


class Pipe:
    def __init__(self, *args):
        self.p = subprocess.Popen(["docker", *map(str, args)], text=True, bufsize=1,
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    def send(self, line):
        self.p.stdin.write(line+"\n")
        self.p.stdin.flush()

    def receive(self, timeout=15):
        if not select.select([self.p.stdout], [], [], timeout)[0]:
            raise TimeoutError("no response on service pipe")
        line = self.p.stdout.readline()
        if not line:
            raise RuntimeError("service pipe closed")
        return line.strip()

    def request(self, obj, limit=15):
        self.send(json.dumps(obj, ensure_ascii=False))
        out = json.loads(self.receive(limit))
        if "error" in out:
            raise RuntimeError(str(out["error"])[:320])
        return out

    def close(self):
        with contextlib.suppress(BrokenPipeError):
            self.p.stdin.close()
        try:
            self.p.wait(2)
        except subprocess.TimeoutExpired:
            self.p.kill()
            self.p.wait()
        self.p.stdout.close()


# The control pipe lives with the original server. No test code is mounted in the worker.
HTTP = """
import json, sys, urllib.request, urllib.error
for line in sys.stdin:
    q=json.loads(line)
    try:
        req=urllib.request.Request('http://127.0.0.1:8065/api/v4'+q['path'],
            data=json.dumps(q['body']).encode() if q['body'] is not None else None,
            method=q['method'],headers={'Content-Type':'application/json','Authorization':'Bearer '+q['token']})
        with urllib.request.urlopen(req,timeout=7) as resp:
            print(json.dumps(dict(body=json.loads(resp.read() or 'null'),token=resp.headers.get('Token',''))))
    except urllib.error.HTTPError as e:
        print(json.dumps(dict(error=str(e.code)+' '+e.read().decode()[:260])))
    except Exception as e:
        print(json.dumps(dict(error=str(e))))
"""


class CandidatePipe(Pipe):
    """Distinguish a malformed candidate response from an unavailable Docker daemon."""
    def receive(self, timeout=15):
        return response_line(self.p.stdout,timeout)

    def exchange(self, send, timeout):
        try:
            if send is not None:
                self.send(send)
            line=self.receive(timeout)
        except (RuntimeError, BrokenPipeError, EOFError) as err:
            code=self.p.wait(timeout=3)
            if code < 0 or code in (125,126,127,137):
                raise
            raise AssertionError(f"worker exited before response ({code})") from err
        except (json.JSONDecodeError, UnicodeDecodeError) as err:
            raise AssertionError("worker returned invalid text") from err
        except TimeoutError as err:
            # Infrastructure loss or a stopped container is not a candidate timeout.
            state=docker("inspect","--format","{{.State.Running}}",self.name)
            if state!="true":
                raise
            raise AssertionError("worker exceeded public response deadline") from err
        out=response_json(line)
        if not isinstance(out,dict) or "error" in out:
            raise AssertionError("worker did not return a successful object")
        return out

    def request(self, obj, limit=15):
        if obj.get("op")=="repair":
            limit=35 if obj.get("hold") else 70
        result=self.exchange(json.dumps(obj),limit)
        op=obj.get("op")
        if op in ("page","sidebar"):
            rows=result.get("items" if op=="page" else "rooms")
            if not isinstance(rows,list) or not all(isinstance(r,dict) for r in rows):
                raise AssertionError("worker did not return an array of records")
        return result


class Lab:
    def __init__(self, real=True):
        self.name = "unread-" + secrets.token_hex(6)
        self.pg, self.mm = self.name+"-pg", self.name+"-mm"
        self.secret = secrets.token_hex(20)
        self.real = real
        self.pipes = []
        self.names = []

    def start(self, name, *args):
        self.names.append(name)
        return docker("run", "--pull=never", "--name", name, "-d", *args)

    def pipe(self, *args, cls=Pipe):
        p = cls(*args)
        self.pipes.append(p)
        return p

    def __enter__(self):
        try:
            self.start(self.pg, "--network", "none", "--memory=768m", "--cpus=1.5",
                       "--tmpfs", "/var/lib/postgresql/data:rw,size=384m",
                       "-e", "POSTGRES_PASSWORD="+self.secret, "-e", "POSTGRES_DB=chat", PG,
                       "postgres", "-c", "listen_addresses=127.0.0.1")
            until(lambda: "accepting connections" in docker("exec", self.pg, "pg_isready",
                "-h", "127.0.0.1", "-U", "postgres", "-d", "chat", check=False))
            self.db = self.pipe("exec", "-i", self.pg, "psql", "-XqAt", "-U", "postgres",
                                "-d", "chat", "-v", "ON_ERROR_STOP=1")
            if self.real:
                self.boot_mm()
            return self
        except BaseException:
            self.close()
            raise

    def sql(self, statement, limit=20):
        # Only one result line per call. Ask for the completion marker separately.
        self.db.send(statement.rstrip().rstrip(";")+";")
        self.db.send("\\echo __end_query__")
        value = self.db.receive(limit)
        if value == "__end_query__":
            return ""
        if self.db.p.stdout.readline().strip() != "__end_query__":
            raise ValueError("expected at most one line")
        return value

    def boot_mm(self):
        for p in ("mattermost", "upstream/server/i18n", "upstream/server/templates"):
            if not (CACHE / p).exists():
                raise FileNotFoundError(p)
        env = dict(MM_SQLSETTINGS_DRIVERNAME="postgres", MM_SQLSETTINGS_DATASOURCE=
                   f"postgres://postgres:{self.secret}@127.0.0.1:5432/chat?sslmode=disable",
                   MM_SERVICESETTINGS_LISTENADDRESS="127.0.0.1:8065",
                   MM_SERVICESETTINGS_SITEURL="http://127.0.0.1:8065",
                   MM_PLUGINSETTINGS_ENABLE="false", MM_LOGSETTINGS_ENABLEFILE="false",
                   MM_LOGSETTINGS_CONSOLELEVEL="WARN", MM_EMAILSETTINGS_SENDEMAILNOTIFICATIONS="false",
                   MM_TEAMSETTINGS_ENABLEOPENSERVER="true", MM_SERVICESETTINGS_ENABLELOCALMODE="false",
                   MM_LOGSETTINGS_ENABLEDIAGNOSTICS="false", MM_SERVICESETTINGS_ENABLEONBOARDINGFLOW="false")
        self.start(self.mm, "--network", "container:"+self.pg, "--memory=1300m", "--cpus=2",
                   "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges",
                   "--tmpfs", "/tmp:mode=1777,size=128m", "--tmpfs", "/app/config:mode=1777",
                   "--tmpfs", "/app/data:mode=1777", "--tmpfs", "/app/logs:mode=1777",
                   "--tmpfs", "/app/plugins:mode=1777", "--tmpfs", "/app/client:mode=1777",
                   "--user", "10001", "-w", "/app", "-v", f"{CACHE}/mattermost:/app/mattermost:ro",
                   "-v", f"{CACHE}/upstream/server/i18n:/app/i18n:ro",
                   "-v", f"{CACHE}/upstream/server/templates:/app/templates:ro",
                   *[a for k, v in env.items() for a in ("-e", k+"="+v)], GO, "./mattermost")
        self.http = self.pipe("exec", "-i", self.mm, "python3", "-u", "-c", HTTP)
        def ready():
            try:
                return self.api("GET", "/system/ping")["status"] == "OK"
            except RuntimeError as e:
                if "pipe closed" in str(e):
                    raise
                return False
        try:
            until(ready, 60)
        except Exception:
            print(docker("logs", "--tail=10", self.mm, check=False).replace(self.secret, "***")[-1300:])
            raise

    def api(self, method, path, token="", body=None):
        result = self.http.request(dict(method=method, path=path, token=token, body=body))
        return result["token"] if path == "/users/login" else result["body"]

    def close(self):
        for p in reversed(self.pipes):
            p.close()
        if self.names:
            docker("rm", "-f", "-v", *self.names, check=False)

    def __exit__(self, *_):
        self.close()
