"""Test server for the dashboard on the PC.

Serves ./dashboard and relays GET requests to the two sites that block
browser pages (Republic Services, Google Calendar) at /proxy?url=...
Only those hosts are allowed. On the frame itself this is not needed.

  python serve.py            -> http://127.0.0.1:8137
  python serve.py --lan      -> also reachable from other devices on the network
"""
import argparse
import http.server
import os
import urllib.parse
import urllib.request

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "dashboard")
ALLOWED = {"www.republicservices.com", "calendar.google.com"}


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        if not self.path.startswith("/proxy?"):
            return super().do_GET()
        qs = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
        url = (qs.get("url") or [""])[0]
        parts = urllib.parse.urlsplit(url)
        if parts.scheme != "https" or parts.hostname not in ALLOWED:
            self.send_error(403, "host not allowed")
            return
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (frame-dashboard)", "Accept": "*/*"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                body = r.read()
                ctype = r.headers.get("Content-Type", "text/plain")
                status = r.status
        except urllib.error.HTTPError as e:
            body, ctype, status = e.read(), "text/plain", e.code
        except Exception as e:  # network error
            self.send_error(502, str(e))
            return
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        pass


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8137)
    ap.add_argument("--lan", action="store_true")
    a = ap.parse_args()
    host = "0.0.0.0" if a.lan else "127.0.0.1"
    print(f"serving {ROOT} on http://{host}:{a.port}")
    http.server.ThreadingHTTPServer((host, a.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
