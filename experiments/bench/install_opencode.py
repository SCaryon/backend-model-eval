"""Provision a pinned Linux OpenCode binary for the networkless Go container."""
import base64
import hashlib
import io
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import urllib.request

from engine import HERE, ROOT, IMAGE, sha, write

VERSION = "1.19.6"
INTEGRITY = {
    "arm64": "WnlZe6BgxKMeauniWrfiKNSq2tkz4FGwAdsBMeN5WPwsxURVu6Qm2eQuv1SvmJYGEmNKxyVfX3m1worvcP+c9Q==",
    "x64": "SUQS023u46+2+wMUej1Cm8VSFpHUd2c6cO4m2r7suRaCgrdIjR1iXr7ebl31xb/gHzaYS65xnj1fxRqHpzhU1A==",
}
RG_INTEGRITY = {
    "arm64":"lQ/5zTG++U0E3IhVgS4EPTTn/U4okncaRMM5GOFfOYZywS4nuD31GhkHbNYlDk5CuDC68+hYJ0/eQeyCKJDA+g==",
    "x64":"mQ3bVrUpnD2vs7QT0vX90Lt0cnUq467uFtEktIdsJJmW296RoSULRGqWgzG1AKxyBpNDD6l4ZO4qKf6SgyC23Q==",
}
BIN = ROOT / ".local/opencode" / VERSION
RELAY = HERE / "relay.go.txt"


def binary(name, version, checksum, exe, folder, archive):
    url = f"https://registry.npmjs.org/{name}/-/{name.split('/')[-1]}-{version}.tgz"
    if archive:
        data = Path(archive).read_bytes()
    else:
        with urllib.request.urlopen(url, timeout=120) as response:
            data = response.read()
    if hashlib.sha512(data).digest() != base64.b64decode(checksum):
        raise ValueError(f"{name} 下载摘要不匹配")
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as tgz:
        (folder/exe).write_bytes(tgz.extractfile("package/bin/"+exe).read())
    (folder/exe).chmod(0o755)


def install(archive=None, rg_archive=None):
    arch = subprocess.check_output(["docker", "image", "inspect", IMAGE, "--format",
                                    "{{.Architecture}}"], text=True).strip()
    cpu = {"amd64":"x64","arm64":"arm64"}[arch]
    package = "opencode-linux-"+cpu
    BIN.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=BIN) as tmp:
        folder = Path(tmp)
        binary(package, VERSION, INTEGRITY[cpu], "opencode", folder, archive)
        binary("@vscode/ripgrep-linux-"+cpu, "1.18.0", RG_INTEGRITY[cpu], "rg", folder, rg_archive)
        shutil.copyfile(RELAY, folder/"relay.go")
        env = dict(PATH=os.environ["PATH"], HOME=str(Path.home()), CGO_ENABLED="0", GOOS="linux",
                   GOARCH=arch, GOENV="off", GOTOOLCHAIN="local", GOPROXY="off", GOWORK="off")
        subprocess.run([os.environ.get("GO_BIN") or "go", "build", "-trimpath", "-o", "relay", "relay.go"],
                       check=True, env=env, cwd=folder)
        hashes = {name: sha((folder/name).read_bytes()) for name in ("relay", "opencode", "rg")}
        for name in hashes:
            (folder/name).replace(BIN/name)
        write(BIN/"installed.json", dict(**hashes, source=sha(RELAY.read_bytes()), arch=arch))
        print(package, VERSION, hashes)


if __name__ == "__main__":
    install()
