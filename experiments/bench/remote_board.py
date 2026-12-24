"""macOS private Quick Tunnel for the read-only benchmark."""
import ipaddress
from html.parser import HTMLParser
import os
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
import fcntl
import time
import re
import signal
import subprocess
import sys
import threading

import lan_board

MOBILE = sys.argv[2:] == ["--ios"]
PASSWORD = sys.argv[2:] == ["--password"]
STANDARD = lan_board.OVERLAYS.parent / "remote-board"
HOME = STANDARD.with_name("remote-board-ios") if MOBILE else STANDARD
if PASSWORD:
    import password_board
    HOME = STANDARD.with_name("remote-board-password")
LOCK = HOME / "lock"
STOP = HOME / "stop"
URL = HOME / "url.txt"
QR = HOME / "qr.png"
LOG = HOME / "service.log"



def email():
    file = STANDARD / "mail"
    value = file.read_text().strip() if file.exists() else input("允许登录的邮箱：").strip()
    if not re.fullmatch(r"[A-Za-z0-9_.+%-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", value):
        raise SystemExit("请在本机 mail 文件中填写一个完整邮箱")
    if not file.exists():
        file.write_text(value + "\n")
    return value


def qr(url):
    code = """
import CoreImage
import Foundation
let filter = CIFilter(name: "CIQRCodeGenerator")!
filter.setValue(Data(CommandLine.arguments[1].utf8), forKey: "inputMessage")
let image = filter.outputImage!
let white = CIImage(color: .white).cropped(to: image.extent.insetBy(dx: -4, dy: -4))
let result = image.composited(over: white).transformed(by: CGAffineTransform(scaleX: 12, y: 12))
try CIContext(options: [.useSoftwareRenderer: true]).writePNGRepresentation(of: result,
    to: URL(fileURLWithPath: CommandLine.arguments[2]), format: .RGBA8,
    colorSpace: CGColorSpaceCreateDeviceRGB())
"""
    subprocess.run(["/usr/bin/swift", "-e", code, url, str(QR)], check=True)


def clear():
    for file in (URL, QR):
        file.unlink(missing_ok=True)


def serve():
    def monitor():
        while not STOP.exists():
            time.sleep(0.3)
        os.kill(os.getpid(), signal.SIGTERM)
    threading.Thread(target=monitor, daemon=True).start()
    clear()
    lan_board.public_scores(lan_board.DEFAULT)
    binary = (STANDARD if PASSWORD else HOME) / "cloudflared"
    if MOBILE and not binary.is_file():
        raise SystemExit("未安装手机兼容版 cloudflared")
    if PASSWORD:
        board = password_board.PasswordBoard(password_board.password())
    else:
        board = lan_board.Board(ipaddress.IPv4Interface("127.0.0.1/32"), 0, lan_board.DEFAULT)
    with board:
        host = "127.0.0.1:%d" % board.server_port
        args = [str(binary) if binary.exists() else "cloudflared", "tunnel",
                "--no-autoupdate", "--protocol", "http2", "--url", "http://" + host,
                "--http-host-header", host]
        if not PASSWORD:
            args.extend(["--allowed-mail", email()])
        proc = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
        try:
            url = None
            protected = False
            ready = False
            for line in proc.stdout:
                if "Settings:" not in line:
                    print(line.rstrip(), flush=True)
                if ready:
                    continue
                match = re.search(r"https://[a-z0-9-]+\.trycloudflare\.com\b", line)
                if match:
                    url = match.group()
                if "Authentication: One-Time PIN" in line:
                    protected = True
                if "Registered tunnel connection" in line:
                    if PASSWORD and url and isinstance(board, password_board.PasswordBoard):
                        board.origin = url
                    elif not (protected and url):
                        raise SystemExit("未确认邮箱验证，已停止")
                    threading.Thread(target=board.serve_forever, daemon=True).start()
                    ready = True
                    URL.write_text(url + "\n")
                    qr(url)
            raise SystemExit("隧道已退出")
        finally:
            clear()
            proc.terminate()
            try:
                proc.wait(timeout=4)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()


def login_redirect(response, url):
    code, _, target = response.partition(" ")
    dest = urlsplit(target)
    if code not in {"301", "302", "303", "307", "308"} or dest.scheme != "https":
        return False
    if dest.netloc == "login.trycloudflare.com" and dest.path == "/authorize":
        return parse_qs(dest.query).get("hostname") == [urlsplit(url).hostname]
    return bool(re.fullmatch(r"[a-z0-9-]+\.cloudflareaccess\.com", dest.netloc))


class LoginPage(HTMLParser):
    """Check the unauthenticated HTML without printing state or cookies."""
    def __init__(self, url):
        super().__init__()
        self.url = url
        self.states = []

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            target = dict(attrs).get("href") or ""
            if login_redirect("302 " + target, self.url):
                self.states.extend(parse_qs(urlsplit(target).query).get("state", []))


def mobile_login_ready(response, url):
    # curl -i can include an HTTP proxy's preliminary CONNECT response.
    headers, _, body = response.replace("\r\n", "\n").partition("\n\n")
    while body.startswith("HTTP/"):
        headers, _, body = body.partition("\n\n")
    if not re.match(r"^HTTP/[\d.]+ 200\b", headers):
        return False
    page = LoginPage(url)
    page.feed(body)
    if len(page.states) != 1 or not page.states[0]:
        return False
    expected = "__Secure-cloudflared-qt-auth-state-" + page.states[0] + "="
    for line in headers.splitlines():
        name, _, value = line.partition(":")
        pair, _, options = value.strip().partition(";")
        if name.lower() != "set-cookie" or not pair.startswith(expected) or pair == expected:
            continue
        attrs = {item.strip().lower() for item in options.split(";")}
        if {"httponly", "secure", "samesite=none", "path=/.cloudflared/qt-auth/callback"} <= attrs:
            return True
    return False


def report():
    if not URL.exists():
        print(f"正在连接，日志见 {LOG}")
        return
    url = URL.read_text().strip()
    if not re.fullmatch(r"https://[a-z0-9-]+\.trycloudflare\.com", url):
        raise SystemExit("地址异常，请重新启动")
    if PASSWORD:
        for path, status in (("/scores.json", "401"), ("/", "200")):
            probe = subprocess.run(
                ["/usr/bin/curl", "-q", "-sS", "--max-time", "10", "-w", "%{http_code}", url + path],
                capture_output=True, text=True)
            if probe.returncode or probe.stdout[-3:] != status or (
                    path == "/" and password_board.MARK not in probe.stdout):
                raise SystemExit("密码入口尚未通过公网检查，请保留隧道，稍后用 status --password 复查。")
        print(url, QR, sep="\n")
        return
    for path in ("/", "/scores.json"):
        probe = subprocess.run(
            ["/usr/bin/curl", "-q", "-sS", "--max-time", "8", "-o", "/dev/null",
             "-w", "%{http_code} %{redirect_url}", url + path],
            capture_output=True, text=True)
        if probe.returncode or not login_redirect(probe.stdout, url):
            raise SystemExit(f"后台运行中，尚未验证公网登录跳转（{path} HTTP {probe.stdout[:3]}）。新域名解析可能需要数分钟，请保留隧道，稍后用 status 复查。")
    if MOBILE:
        html = subprocess.run(
            ["/usr/bin/curl", "-q", "-ifsS", "--max-time", "10", "-H", "Accept: text/html", url + "/"],
            capture_output=True, text=True)
        if html.returncode or not mobile_login_ready(html.stdout, url):
            raise SystemExit("未确认手机登录页及对应的状态 Cookie，请稍后再查")
    print(url, QR, sep="\n")


def main(action):
    os.umask(0o077)
    STANDARD.mkdir(parents=True, exist_ok=True)
    HOME.mkdir(parents=True, exist_ok=True)
    if action not in ("start", "status", "stop"):
        raise SystemExit("使用 start / status / stop，可附加 --ios 或 --password")
    with LOCK.open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            if action == "stop":
                STOP.touch()
                fcntl.flock(lock, fcntl.LOCK_EX)
                print("已停止外网榜单")
            else:
                report()
            return
        clear()
        if action != "start":
            print(f"未运行，日志见 {LOG}")
            return
        if PASSWORD:
            password_board.password()
        else:
            email()
        STOP.unlink(missing_ok=True)
        with LOG.open("w") as log:
            child = subprocess.Popen(
                [sys.executable, "-Bu", str(Path(__file__).resolve()), "_serve", *sys.argv[2:]],
                stdin=subprocess.DEVNULL, stdout=log, stderr=log,
                start_new_session=True, pass_fds=(lock.fileno(),))
        for _ in range(60):
            if child.poll() is not None:
                raise SystemExit(f"启动失败，日志见 {LOG}")
            if URL.exists() and QR.exists():
                report()
                return
            time.sleep(0.5)
        print(f"正在后台连接，日志见 {LOG}")


if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[2:] not in ([], ["--ios"], ["--password"]):
        raise SystemExit("使用 start / status / stop，可附加 --ios 或 --password")
    if sys.argv[1] == "_serve":
        serve()
    else:
        main(sys.argv[1])
