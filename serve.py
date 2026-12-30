# The test page's server: python3 serve.py
# It tells browsers to ask again before using a cached file, so a changed script is never mixed with old ones,
# and it carries the smart bike's network connection to the page (bike.py).
import http.server, functools, json, os
from bike import Bike

bike = Bike()


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def do_POST(self):
        # the X-Bike header keeps other web sites out: a browser asks leave before sending it, and gets none
        if self.path != '/bike' or self.headers.get('X-Bike') != '1':
            return self.send_error(404)
        try:
            ask = json.loads(self.rfile.read(min(int(self.headers.get('Content-Length', 0)), 1000)) or '{}')
            reply = json.dumps(bike.request(ask)).encode()
        except (ValueError, AttributeError):
            return self.send_error(400)
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(reply)))
        self.end_headers()
        self.wfile.write(reply)

    def log_message(self, fmt, *args):
        if self.command != 'POST':  # the bike is asked several times a second
            super().log_message(fmt, *args)


root = os.path.dirname(os.path.abspath(__file__))
port = int(os.environ.get('PORT', 8766))
http.server.ThreadingHTTPServer(('127.0.0.1', port), functools.partial(Handler, directory=root)).serve_forever()
