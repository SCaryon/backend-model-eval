"""Local session gate for the password-only board. Never serve a directory."""
from collections import deque
from hashlib import sha256
from http.server import ThreadingHTTPServer
import ipaddress
import os
from pathlib import Path
import re
import secrets
import threading
import time
from urllib.parse import parse_qs

import lan_board

KEY = Path.home() / ".config/backend-model-eval/board-password.txt"
TTL = 7 * 86400
COOKIE = "__Host-bench-session"
MARK = 'id="board-login"'


def password(path=KEY):
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    if not path.exists():
        with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as out:
            out.write(secrets.token_urlsafe(18) + "\n")
    if path.is_symlink() or not path.is_file() or path.stat().st_mode & 0o077:
        raise ValueError("密码文件需为仅本人可读的普通文件")
    value = path.read_text().strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]{24}", value):
        raise ValueError("密码文件格式不正确")
    return value


class PasswordBoard(lan_board.Board):
    def __init__(self, secret):
        if not re.fullmatch(r"[A-Za-z0-9_-]{24}", secret):
            raise ValueError("需要随机生成的访问密码")
        self.digest = sha256(secret.encode()).digest()
        self.sessions = {}
        self.failures = deque()
        self.guard = threading.Lock()
        self.origin = None
        self.subnet = ipaddress.IPv4Network("127.0.0.1/32")
        self.source = lan_board.DEFAULT
        ThreadingHTTPServer.__init__(self, ("127.0.0.1", 0), PasswordRequest)

    def authenticate(self, candidate):
        # Only generated high-entropy keys are supported. Limit attempts across the tunnel.
        with self.guard:
            now = time.monotonic()
            while self.failures and self.failures[0] <= now - 60:
                self.failures.popleft()
            if len(self.failures) >= 15:
                return 429, None
            if not secrets.compare_digest(sha256(candidate.encode()).digest(), self.digest):
                self.failures.append(now)
                return 401, None
            self.sessions = {k: v for k, v in self.sessions.items() if v > now}
            if len(self.sessions) >= 64:
                del self.sessions[next(iter(self.sessions))]
            token = secrets.token_urlsafe(32)
            self.sessions[token] = now + TTL
            return 303, token


class PasswordRequest(lan_board.Request):
    def allowed_host(self):
        local = "127.0.0.1:%d" % self.server.server_port
        return (self.server.origin and self.headers.get_all("Host") == [local]
                and self.headers.get("X-Forwarded-Proto", "https") == "https")

    def token(self):
        items = [v.strip().partition("=")[2] for line in self.headers.get_all("Cookie", [])
                 for v in line.split(";") if v.strip().startswith(COOKIE + "=")]
        return items[0] if len(items) == 1 else ""

    def login_page(self, status=200, message=""):
        page = LOGIN.replace("{{message}}", message)
        self.send_response(status)
        body = page.encode()
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "private, no-store")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "same-origin")
        self.send_header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'")
        if status == 429:
            self.send_header("Retry-After", "60")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def do_GET(self):
        if not self.allowed_host():
            return self.reply(403)
        if self.path not in ("/", "/index.html", "/scores.json"):
            return self.reply(404)
        with self.server.guard:
            valid = self.server.sessions.get(self.token(), 0) > time.monotonic()
        if not valid:
            if self.path == "/scores.json":
                return self.reply(401)
            return self.login_page()
        return super().do_GET()

    do_HEAD = do_GET

    def reply(self, code, body=b"", content_type="text/plain"):
        if code == 200 and content_type == "text/html":
            # Only the password view has logout and expiry handling.
            body = body.replace(b"</main>", LOGOUT.encode() + b"</main>", 1)
            body = body.replace(b"if(!response.ok)throw Error();",
                                b"if(response.status===401){location.replace('/');return;}if(!response.ok)throw Error();", 1)
        super().reply(code, body, content_type)

    def do_POST(self):
        # A POST form must come from our exact public HTTPS origin. The logout
        # fetch uses a custom same-origin header (the board uses no-referrer).
        if not self.allowed_host() or self.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin":
            return self.reply(403)
        if self.path == "/logout" and self.headers.get("X-Board-Logout") == "1":
            with self.server.guard:
                self.server.sessions.pop(self.token(), None)
            return self.redirect("")
        if self.path != "/login":
            return self.reply(404)
        if self.headers.get_all("Origin") != [self.server.origin]:
            return self.reply(403)
        sizes = self.headers.get_all("Content-Length", [])
        if (self.headers.get("Transfer-Encoding") or len(sizes) != 1
                or not re.fullmatch(r"[0-9]{1,3}", sizes[0])
                or self.headers.get_content_type() != "application/x-www-form-urlencoded"):
            return self.reply(400)
        try:
            raw = self.rfile.read(int(sizes[0]))
            form = parse_qs(raw.decode(), max_num_fields=2)
        except (ValueError, OSError):
            return self.reply(400)
        values = form.get("password", [])
        code, token = self.server.authenticate(values[0] if len(values) == 1 else "")
        if code == 303:
            return self.redirect(token)
        self.login_page(code, "尝试次数过多，请一分钟后再试。" if code == 429 else "密码有误，请重试。")

    def redirect(self, token):
        self.send_response(303)
        self.send_header("Location", "/")
        self.send_header("Cache-Control", "private, no-store")
        self.send_header("Set-Cookie", f"{COOKIE}={token}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age={TTL if token else 0}")
        self.send_header("Content-Length", "0")
        self.end_headers()


LOGOUT = """<p style="text-align:right;margin-top:16px"><button type="button" id="signout">退出登录</button></p>
<script>document.getElementById('signout').onclick=async function(){
try{const r=await fetch('/logout',{method:'POST',headers:{'X-Board-Logout':'1'},redirect:'manual'});
if(r.type==='opaqueredirect'){location.replace('/');return}}catch{}
this.textContent='退出失败，点击重试'}</script>"""

LOGIN = """<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>实时榜 · 登录</title>
<style>
*{box-sizing:border-box}body{background:#f5f6fa;color:#192139;margin:0;display:grid;min-height:94vh;place-items:center;padding:18px;font:16px/1.6 system-ui,-apple-system,sans-serif}
main{width:min(100%,390px);border-radius:20px;background:white;padding:32px;border:1px solid #e1e5ed;box-shadow:0 10px 40px #19213908}
svg{display:block}h1{font-size:24px;letter-spacing:-.5px;margin:20px 0 2px}p{margin:0;color:#657189;font-size:14px}
form{margin:24px 0 0}label{font-size:14px;font-weight:600}input,button{width:100%;font:inherit;border-radius:10px;padding:11px 14px}
input{border:1px solid #cbd2e0;margin-top:7px}input:focus{outline:2px solid #5045d9}button{border:0;background:#5045d9;color:white;font-weight:600;cursor:pointer;margin-top:18px}
[role=alert]:not(:empty){color:#bb3c4a;margin-top:10px}small{display:block;margin-top:14px;font-size:13px;color:#657189}
</style></head><body><main>
<svg width="44" height="44" viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" rx="14" fill="#5045d9"/><path d="M13 33V24M24 33V13M35 33V19" stroke="white" stroke-width="6" stroke-linecap="round"/></svg>
<h1>实时榜</h1><p>AI 模型后端开发能力评测</p>
<form id="board-login" method="post" action="/login">
<label for="password">访问密码</label>
<input id="password" type="password" name="password" autocomplete="current-password" required maxlength="128">
<p role="alert">{{message}}</p><button type="submit">查看榜单</button></form>
<small>登录有效期为 7 天。使用公用设备时，请在查看后退出登录。</small>
</main></body></html>"""
