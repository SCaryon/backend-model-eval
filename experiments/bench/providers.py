"""Provider adapters return runtime credentials separately from public receipts."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from engine import HERE, ROOT, read
from registry import POLICIES
import opencode_runner as oc


def program(provider):
    config = ROOT / ".local/repair-140-tools.json"
    overrides = read(config) if config.is_file() else {}
    explicit = os.environ.get(provider.upper() + "_BIN")
    path = explicit or overrides.get(provider)
    if not explicit and (not path or not os.path.isfile(path)):
        path = shutil.which(provider) or (shutil.which("antigravity") if provider == "agy" else None)
    if not path or not os.path.isfile(path) or not os.access(path, os.X_OK):
        raise RuntimeError(f"找不到 {provider}，请配置 {provider.upper()}_BIN")
    return str(Path(path).absolute())


def client(op, config):
    cmd = ["node", str(HERE/"client.mjs"), op, json.dumps(config)]
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=70 if op=="check" else (3300 if config.get("toolkit") else 2820))
    if p.returncode:
        raise RuntimeError(f"{config['provider']} {op} 未完成 " + p.stderr[-750:])
    if op == "check":
        return json.loads(p.stdout)


class SessionProvider:
    def __init__(self, name):
        self.name = name

    def configure(self, plan, args, label):
        pass

    def check(self, plan, resources):
        config = {"provider":self.name, "executable":program(self.name)}
        check = config
        if self.name == "agy":
            # One private executable for the entire batch. An installer replacing
            # the desktop copy must not affect this or any queued assignment.
            source = Path(config["executable"])
            folder = resources.enter_context(tempfile.TemporaryDirectory(prefix="bench-agy-"))
            pinned = Path(folder) / source.name
            shutil.copyfile(source, pinned)
            pinned.chmod(0o500)
            config["executable"] = str(pinned)
            check = dict(config, original=str(source))
        verified = client("check", check)
        return {**config, "binary":verified["binary"]}, verified

    def launch(self, plan, job, task, dest, runtime):
        key = job["key"]
        if task.get("repository"):
            import repository
            from engine import sha
            root = repository.runtime(repository.CANDIDATES[key])
            toolkit_sha = task.get("runtime", {}).get("toolkit.sha256") or sha((root/"toolkit.sha256").read_bytes())
            runtime = dict(runtime, repositoryArchive=task["archive"], toolkit=str(root/"sdk.tar"),
                           toolkitSha=toolkit_sha)
        client("run", {**runtime, "key":key, "model":job["label"].split(":",1)[1],
                       "starter":task["starterSha256"], "promptHash":task["promptHash"],
                       "suffix":POLICIES[key].suffix, "effort":plan["effort"], "out":str(dest)})


class OpenCodeProvider:
    def configure(self, plan, args, label):
        spec = args.oc_specs[label].copy()
        spec["configHash"] = oc.digest(oc.config(spec))
        plan.setdefault("opencode", {})[label] = spec

    def check(self, plan, resources):
        receipt = oc.check(list(plan["opencode"].values()))
        return receipt, receipt

    def launch(self, plan, job, task, dest, runtime):
        oc.launch(job["key"], ROOT/task["archive"], task["starterSha256"], dest,
                  plan["opencode"][job["label"]], runtime, task["promptHash"])


PROVIDERS = {"codex":SessionProvider("codex"), "agy":SessionProvider("agy"), "opencode":OpenCodeProvider()}
