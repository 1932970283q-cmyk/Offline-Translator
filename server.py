"""Serve only this packaged app on loopback. Python 3.8+, stdlib only."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import webbrowser

ROOT = Path(__file__).resolve().parent
FILES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/index.html": ("index.html", "text/html; charset=utf-8"),
    "/app.js": ("app.js", "application/javascript; charset=utf-8"),
    "/worker.js": ("worker.js", "application/javascript; charset=utf-8"),
    "/quality.js": ("quality.js", "application/javascript; charset=utf-8"),
    "/style.css": ("style.css", "text/css; charset=utf-8"),
    "/engine/bergamot-translator.js": ("engine/bergamot-translator.js", "application/javascript"),
    "/engine/bergamot-translator.wasm": ("engine/bergamot-translator.wasm", "application/wasm"),
    **{"/model/" + name: ("model/" + name, "application/octet-stream") for name in (
        "model.enzh.intgemm.alphas.bin", "lex.50.50.enzh.s2t.bin",
        "srcvocab.enzh.spm", "trgvocab.enzh.spm")}
}
CSP = ("default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; "
       "worker-src 'self'; connect-src 'self'; style-src 'self'; "
       "img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")

class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def end_headers(self):
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        super().end_headers()
        self.close_connection = True

    def log_message(self, *_args):
        pass

    def do_GET(self):
        self._serve(False)

    def do_HEAD(self):
        self._serve(True)

    def _serve(self, head):
        if self.headers.get("Host") != f"127.0.0.1:{self.server.server_port}":
            self.send_error(403, "Invalid host")
            return
        item = FILES.get(self.path.partition("?")[0])
        if not item:
            self.send_error(404, "Not found")
            return
        path, mime = ROOT / item[0], item[1]
        try:
            with path.open("rb") as f:
                self.send_response(200)
                self.send_header("Content-Type", mime)
                self.send_header("Content-Length", str(path.stat().st_size))
                self.end_headers()
                if not head:
                    while True:
                        buf = f.read(262144)
                        if not buf:
                            break
                        self.wfile.write(buf)
        except FileNotFoundError:
            self.send_error(404, "Required file missing")
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_POST(self):
        self.send_error(405, "Method not allowed")

class LocalServer(ThreadingHTTPServer):
    daemon_threads = True

def main():
    parser = argparse.ArgumentParser(description="Offline English to Chinese translator")
    parser.add_argument("--port", type=int, default=0, help="0 picks a free local port")
    parser.add_argument("--no-open", action="store_true", help="Do not launch browser")
    args = parser.parse_args()
    with LocalServer(("127.0.0.1", args.port), Handler) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print("Offline translator: " + url, flush=True)
        print("Keep this window open; close it or press Ctrl+C to stop.", flush=True)
        if not args.no_open:
            try:
                webbrowser.open(url)
            except Exception:
                print("Open the URL above manually.", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass

if __name__ == "__main__":
    main()
