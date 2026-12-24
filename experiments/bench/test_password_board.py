"""Loopback only, generated fixture password and in-memory sessions."""
from http.client import HTTPConnection
from pathlib import Path
import secrets
import sys
import tempfile
import threading
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import password_board as gate


class PasswordTests(unittest.TestCase):
    def setUp(self):
        self.key = secrets.token_urlsafe(18)
        self.board = gate.PasswordBoard(self.key)
        self.board.origin = "https://example.trycloudflare.com"
        threading.Thread(target=self.board.serve_forever, args=(0.02,), daemon=True).start()
        self.addCleanup(self.board.server_close)
        self.addCleanup(self.board.shutdown)

    def req(self, path, method="GET", body=None, **headers):
        conn = HTTPConnection(*self.board.server_address, timeout=5)
        try:
            conn.request(method, path, body, headers)
            r = conn.getresponse()
            return r.status, r.headers, r.read()
        finally:
            conn.close()

    def login(self, key, origin=None):
        return self.req("/login", "POST", "password="+key,
                        Origin=origin or self.board.origin,
                        **{"Content-Type":"application/x-www-form-urlencoded"})

    def test_closed(self):
        for method in ("GET", "HEAD"):
            self.assertEqual(self.req("/scores.json", method)[0], 401)
            self.assertEqual(self.req("/index.html", method)[0], 200)
        for route in ("/", "/index.html"):
            body = self.req(route)[2]
            self.assertIn(gate.MARK.encode(), body)
            self.assertNotIn(self.key.encode(), body)
            self.assertNotIn(b"const snapshot", body)
        self.assertEqual(self.req("/.git/config")[0], 404)
        self.assertEqual(self.req("/", Host="other")[0], 403)
        self.assertEqual(self.login(self.key, "https://other.example")[0], 403)
        self.assertEqual(self.req("/scores.json",Cookie=gate.COOKIE+"=bogus")[0],401)
        self.board.origin = None
        self.assertEqual(self.req("/")[0],403)

    def test_session(self):
        code, headers, _ = self.login(self.key)
        self.assertEqual(code,303)
        raw = headers["Set-Cookie"]
        for attr in ("Secure", "HttpOnly", "SameSite=Lax", "Max-Age=604800", "Path=/"):
            self.assertIn(attr, raw)
        cookie = raw.split(";")[0]
        page = self.req("/",Cookie=cookie)[2]
        self.assertIn(b"response.status===401",page)
        self.assertIn(b'id="signout"',page)
        for _ in range(4):
            code, h, data = self.req("/scores.json",Cookie=cookie)
            self.assertEqual(code,200)
            self.assertIn("no-store",h["Cache-Control"])
            self.assertIn(b'"standings"', data)
        self.assertEqual(self.req("/scores.json", Cookie=cookie+"; "+cookie)[0],401)
        self.assertEqual(self.req("/logout","POST",Cookie=cookie,**{"X-Board-Logout":"1"})[0],303)
        self.assertEqual(self.req("/scores.json",Cookie=cookie)[0],401)
        another = self.login(self.key)[1]["Set-Cookie"].split(";")[0]
        self.board.sessions[another.split("=")[1]] = 0
        self.assertEqual(self.req("/scores.json",Cookie=another)[0],401)

    def test_limit_and_permissions(self):
        with tempfile.TemporaryDirectory() as tmp:
            key = Path(tmp)/"key"
            self.assertEqual(gate.password(key),gate.password(key))
            self.assertEqual(key.stat().st_mode & 0o777,0o600)
        for _ in range(15):
            self.assertEqual(self.login("incorrect")[0],401)
        self.assertEqual(self.login("incorrect")[0],429)


if __name__ == "__main__":
    unittest.main()
