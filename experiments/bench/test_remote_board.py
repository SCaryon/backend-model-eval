"""Only synthetic responses. No DNS, live tunnel or user profile needed."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import remote_board

URL = "https://example.trycloudflare.com"
LOGIN = "https://login.trycloudflare.com/authorize?hostname=example.trycloudflare.com"
COOKIE = ("set-cookie: __Secure-cloudflared-qt-auth-state-abc=example; "
          "Path=/.cloudflared/qt-auth/callback; HttpOnly; Secure; SameSite=None")
HTML = f'<html>\n\n<a href="{LOGIN}&amp;state=abc">Login</a></html>'
RESPONSE = "HTTP/2 200\r\n" + COOKIE + "\r\n\r\n" + HTML


class RemoteBoardTest(unittest.TestCase):
    def test_broker_redirect(self):
        self.assertTrue(remote_board.login_redirect("302 " + LOGIN, URL))
        for bad in ("200 " + LOGIN, "302 " + LOGIN.replace("https:", "http:"),
                    "302 " + LOGIN.replace("example.", "other."),
                    "302 " + LOGIN.replace(".com/", ".com.example.org/")):
            self.assertFalse(remote_board.login_redirect(bad, URL))

    def test_login_page_and_cookie(self):
        for prefix in ("", "HTTP/1.1 200 Connection established\r\n\r\n"):
            self.assertTrue(remote_board.mobile_login_ready(prefix + RESPONSE, URL))

    def test_missing_or_mismatched_cookie(self):
        for item in (COOKIE, "Secure;", "HttpOnly;", "SameSite=None", "state-abc",
                     "=example;", "state=abc", "200", "hostname=example", "callback"):
            with self.subTest(item=item):
                self.assertFalse(remote_board.mobile_login_ready(RESPONSE.replace(item, ""), URL))


if __name__ == "__main__":
    unittest.main()
