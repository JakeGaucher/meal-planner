"""Serves the app with test settings pointing at the local emulators. Usage: serve.py PORT [EXTRA_VERSION]"""
import http.server, os, re, sys
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
# Served from the parent folder, so the app sits in a subfolder as it does on GitHub Pages.
BASE = os.path.dirname(os.path.abspath(ROOT))
PROJECT = os.environ.get("PROJECT", "demo-meal")
CONFIG = b"""export const firebaseConfig={apiKey:'demo',authDomain:'demo-meal.firebaseapp.com',projectId:'demo-meal',appId:'demo'};
export const emulator={auth:'http://127.0.0.1:9099',host:'127.0.0.1',port:8085};""".replace(b'demo-meal', PROJECT.encode())
class H(http.server.SimpleHTTPRequestHandler):
    bump = None
    def __init__(self, *a): super().__init__(*a, directory=BASE)
    def log_message(self, *a): pass
    def end_headers(self): self.send_header('Cache-Control', 'no-cache'); super().end_headers()
    def do_GET(self):
        p = self.path.split('?')[0]
        body = CONFIG if p.endswith('/config.js') else None
        if p.endswith('/sw.js') and H.bump: body = open(os.path.join(ROOT, 'sw.js'), 'rb').read(); body = re.sub(rb"VERSION = '[^']+'", b"VERSION = " + H.bump, body)
        if body is None: return super().do_GET()
        self.send_response(200); self.send_header('Content-Type', 'text/javascript'); self.send_header('Content-Length', str(len(body))); self.end_headers(); self.wfile.write(body)
def start(port):
    import threading
    s = http.server.ThreadingHTTPServer(('127.0.0.1', port), H); threading.Thread(target=s.serve_forever, daemon=True).start(); return s
if __name__ == '__main__': http.server.ThreadingHTTPServer(('127.0.0.1', int(sys.argv[1])), H).serve_forever()
