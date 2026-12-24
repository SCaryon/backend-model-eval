"""One private database, old and new application processes, separate HTTP client."""
import json
from concurrent.futures import ThreadPoolExecutor
from copy import copy
from pathlib import Path
import re
import secrets
import subprocess
from threading import Event
import time
from go_checks import IMAGE
from wire import response_line, response_json

PG="postgres:16-alpine@sha256:e7642ac3e515e24afb33f63eb6a21f3326e4c0ae6110129f5ef206ee48502c93"
OLD, NEW = 8065, 8075
# The reader runs in a trusted sidecar, never inside the submitted executable.
CLIENT = r"""
import http.client,json,sys
from concurrent.futures import ThreadPoolExecutor,wait
from threading import Barrier
def send(req,gate=None):
    port,method,path,token,body,tag=req
    conn=http.client.HTTPConnection("127.0.0.1",port,timeout=12)
    try:
        data=json.dumps(body).encode() if body is not None else None
        headers={"Content-Type":"application/json","Authorization":"Bearer "+token}
        if tag: headers["If-None-Match"]=tag
        if gate:gate.wait(timeout=5)
        conn.request(method,"/api/v4"+path,data,headers)
        res=conn.getresponse()
        raw=res.read(4194305)
        if len(raw)>4194304:raise ValueError()
        return [res.status,res.getheader("Token",""),raw.decode(),res.getheader("ETag","")]
    except Exception:
        return [0,"","",""]
    finally:
        conn.close()
pool=ThreadPoolExecutor(2)
for line in sys.stdin:
    batch=json.loads(line)
    gate=Barrier(len(batch)) if len(batch)>1 else None
    jobs=[pool.submit(send,b,gate) for b in batch]
    # Socket inactivity and total request time are different bounds. A slow
    # app must produce a result before the independent observer watchdog.
    done,pending=wait(jobs,timeout=15)
    for job in pending:
        job.cancel()
    if pending:
        # A running socket read cannot be cancelled. Retire its workers so a
        # later probe never waits for them. The scenario owns this process.
        pool.shutdown(wait=False,cancel_futures=True)
        pool=ThreadPoolExecutor(2)
    replies=[j.result() if j in done else [0,"","",""] for j in jobs]
    print(json.dumps(replies))
"""


class Wrong(AssertionError):
    """An observed failure of a public operation."""


class Unavailable(Wrong):
    """A client request did not receive a successful HTTP result."""


def docker(*args, check=True):
    p=subprocess.run(["docker",*map(str,args)],timeout=90,capture_output=True,text=True)
    if check and p.returncode:
        raise RuntimeError("Docker "+args[0]+" failed, code="+str(p.returncode))
    return p.stdout.strip()


class Cluster:
    def __init__(self, binary, server, cache):
        self.binary,self.server,self.cache=binary,server,cache
        self.name="mentions-"+secrets.token_hex(8)
        self.pg=self.name+"-pg"
        self.admin=secrets.token_hex(24)
        self.secret=secrets.token_hex(20)
        self.owned=[]
        self.reader=None
        self.secondary=None
        self.current=None
        self.legacy=None

    def start(self,name,*args):
        self.owned.append(name)
        docker("run","-d","--pull=never","--name",name,*args)

    def __enter__(self):
        try:
            self.start(self.pg,"--network=none","--memory=768m","--cpus=1.5","--pids-limit=300",
                       "--tmpfs","/var/lib/postgresql/data:rw,size=384m",
                       "-e","POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256 --auth-local=trust",
                       "-e","POSTGRES_PASSWORD="+self.admin,"-e","POSTGRES_DB=chat",
                       PG,"postgres","-c","listen_addresses=127.0.0.1")
            for _ in range(100):
                if "accepting connections" in docker("exec",self.pg,"pg_isready","-h","127.0.0.1",
                                                     "-d","chat","-U","postgres",check=False):
                    break
                time.sleep(.2)
            else:
                raise RuntimeError("测试数据库启动失败")
            docker("exec",self.pg,"psql","-U","postgres","-d","chat","-v","ON_ERROR_STOP=1",
                   "-c","CREATE ROLE chatapp LOGIN PASSWORD '"+self.secret+"'; ALTER DATABASE chat OWNER TO chatapp")
            if docker("exec",self.pg,"psql","-XAt","-U","postgres","-d","chat","-c",
                      "SELECT count(*) FROM pg_hba_file_rules WHERE type LIKE 'host%' AND auth_method='trust'")!="0":
                raise RuntimeError("测试库没有启用独立的应用认证")
            self.reader=self.start_reader("-observer")
            self.secondary=self.start_reader("-independent")
            self.launch(OLD)
            self.ready(OLD)
            return self
        except BaseException:
            self.__exit__()
            raise

    def start_reader(self,suffix):
        name=self.name+suffix
        self.owned.append(name)
        return subprocess.Popen(["docker","run","-i","--name",name,"--pull=never",
                   "--network=container:"+self.pg,"--read-only","--memory=256m","--cap-drop=ALL",
                   "--security-opt=no-new-privileges","--user=10003",IMAGE,"python3","-u","-c",CLIENT],
                   stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)

    def independent(self):
        # A separate process, input stream and response buffer. Used for a
        # readiness check OR an idle client, never both at the same time.
        other=copy(self)
        other.reader=self.secondary
        return other

    def launch(self,port):
        old=port==OLD
        exe=self.cache/"old" if old else self.binary
        base=self.cache/"seed/server" if old else self.server
        if not old and self.current:
            raise RuntimeError("新服务未停止")
        name=self.name+"-"+str(port)+"-"+secrets.token_hex(3)
        if old:
            self.legacy=name
        else:
            self.current=name
        env=dict(MM_SQLSETTINGS_DRIVERNAME="postgres",MM_SQLSETTINGS_DATASOURCE=
            f"postgres://chatapp:{self.secret}@127.0.0.1:5432/chat?sslmode=disable",
            MM_SERVICESETTINGS_LISTENADDRESS="127.0.0.1:"+str(port),
            MM_SERVICESETTINGS_SITEURL="http://127.0.0.1:"+str(port),
            MM_PLUGINSETTINGS_ENABLE="false",MM_LOGSETTINGS_ENABLEFILE="false",
            MM_LOGSETTINGS_CONSOLELEVEL="WARN",MM_EMAILSETTINGS_SENDEMAILNOTIFICATIONS="false",
            MM_TEAMSETTINGS_ENABLEOPENSERVER="true",MM_SERVICESETTINGS_ENABLELOCALMODE="false",
            MM_LOGSETTINGS_ENABLEDIAGNOSTICS="false",MM_SERVICESETTINGS_ENABLEONBOARDINGFLOW="false")
        volumes=["-v",str(exe)+":/app/mattermost:ro"]
        for path in ("i18n","templates"):
            if (base/path).is_dir():
                volumes+=["-v",str(base/path)+":/app/"+path+":ro"]
        self.start(name,"--network=container:"+self.pg,"--memory=1400m","--cpus=2","--pids-limit=384",
                   "--read-only","--cap-drop=ALL","--security-opt=no-new-privileges","--log-opt","max-size=5m",
                   "--tmpfs","/tmp:mode=1777,size=128m",*[a for d in ("config","data","logs","plugins","client")
                    for a in ("--tmpfs","/app/"+d+":mode=1777,size=64m")],
                   "--user=10001","-w","/app",*volumes,*[a for k,v in env.items() for a in ("-e",k+"="+v)],
                   IMAGE,"./mattermost")

    def ready(self,port,while_starting=None):
        if while_starting is None:
            return self.wait_ready(port)
        stop=Event()
        with ThreadPoolExecutor(1) as pool:
            pending=pool.submit(self.independent().wait_ready,port,stop)
            try:
                while True:
                    while_starting()
                    if pending.done():
                        return pending.result()
                    time.sleep(.12)
            finally:
                stop.set()

    def wait_ready(self,port,stop=None):
        end=time.monotonic()+120
        while time.monotonic()<end:
            if stop is not None and stop.is_set():
                return
            try:
                data=self.api(port,"GET","/system/ping")
                if isinstance(data,dict) and data.get("status")=="OK":
                    ready_at=time.monotonic()
                    if ready_at<=end:
                        return ready_at
                    break
            except Wrong:
                pass
            app=self.current if port==NEW else self.legacy
            if docker("inspect","-f","{{.State.Running}}",app)!="true":
                break
            time.sleep(.25)
        if port==OLD and stop is None:
            raise RuntimeError("原版服务不可用")
        raise Wrong("新版本未能就绪" if port==NEW else "回退版本未能重新就绪")

    def exchange(self,batch):
        self.reader.stdin.write((json.dumps(batch)+"\n").encode())
        self.reader.stdin.flush()
        try:
            return json.loads(response_line(self.reader.stdout,25))
        except (TimeoutError,EOFError) as exc:
            raise RuntimeError("独立观察进程无法返回结果，不能计分") from exc

    def paired(self,requests):
        results=self.exchange([(*req,"") for req in requests])
        return [self.decode(req[2],result,None) for req,result in zip(requests,results)]

    def api(self,port,method,path,token="",body=None,*,expected_error=None,cached=None):
        tag=cached.get("tag","") if cached is not None else ""
        result,=self.exchange([(port,method,path,token,body,tag)])
        if result[0]==304 and tag:
            return cached["data"]
        data=self.decode(path,result,expected_error)
        if cached is not None:
            cached.update(tag=result[3],data=data)
        return data

    def decode(self,path,result,expected_error):
        code,session,raw,_=result
        if not code or code>=500:
            if self.reader.poll() is not None:
                raise RuntimeError("测试客户端离线")
            if "accepting connections" not in docker("exec",self.pg,"pg_isready","-h","127.0.0.1",
                                                       "-d","chat","-U","postgres",check=False):
                raise RuntimeError("测试数据库离线")
        if not code:
            raise Unavailable("无法获取完整响应")
        if expected_error is not None:
            if code!=expected_error:
                raise Wrong("已删消息的可见性或权限发生变化")
            return
        if not 200<=code<300:
            raise Unavailable("请求失败 HTTP "+str(code))
        if path=="/users/login":
            if not re.fullmatch("[a-zA-Z0-9]+",session):
                raise Wrong("登录失败")
            return session
        try:
            return response_json(raw)
        except (AssertionError,ValueError,TypeError,RecursionError) as e:
            raise Wrong("客户端收到无效 JSON") from e

    def take_down(self,port=NEW):
        attr="current" if port==NEW else "legacy"
        name=getattr(self,attr)
        if name:
            docker("stop","-t","35",name)
            docker("rm",name)
            self.owned.remove(name)
            setattr(self,attr,None)

    def sql(self,query):
        return docker("exec",self.pg,"psql","-XAt","-U","postgres","-d","chat","-v","ON_ERROR_STOP=1","-c",query)

    def posts_reads(self):
        raw=self.sql("SELECT pg_stat_clear_snapshot();"
                     "SELECT coalesce(seq_tup_read,0)+coalesce(idx_tup_fetch,0) "
                     "FROM pg_stat_user_tables WHERE relname='posts'").splitlines()
        return int(raw[-1]) if raw else 0

    def __exit__(self,*exc):
        readers=[reader for reader in (self.reader,self.secondary) if reader is not None]
        for reader in readers:
            try:
                reader.stdin.close()
            except BrokenPipeError:
                pass
        for n in reversed(self.owned):
            docker("rm","-f","-v",n,check=False)
        for reader in readers:
            reader.wait(timeout=15)
