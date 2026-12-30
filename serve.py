# The test page's server: python3 serve.py
# It tells browsers to ask again before using a cached file, so a changed script is never mixed with old ones.
import http.server, functools, os

class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

root = os.path.dirname(os.path.abspath(__file__))
http.server.ThreadingHTTPServer(('127.0.0.1', 8766), functools.partial(Handler, directory=root)).serve_forever()
