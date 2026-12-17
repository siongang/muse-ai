"""Run the isolated landing gateway against two synthetic loopback upstreams."""

import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import socket
import subprocess
from threading import Thread
from time import monotonic, sleep


class Upstream(BaseHTTPRequestHandler):
    def reply(self):
        self.server.requests.append((self.command, self.path, dict(self.headers)))
        self.rfile.read(int(self.headers.get("Content-Length", "0")))
        self.send_response(self.server.result)
        self.end_headers()

    do_GET = do_HEAD = do_POST = reply

    def log_message(self, *_args):
        pass


def check(port, method, path, expected, headers=None, body=None):
    with_connection = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
    try:
        with_connection.request(method, path, headers=headers or {}, body=body)
        response = with_connection.getresponse()
        assert response.status == expected, (method, path, expected, response.status)
        response.read()
    finally:
        with_connection.close()


def main():
    with ThreadingHTTPServer(("127.0.0.1", 0), Upstream) as web, ThreadingHTTPServer(
        ("127.0.0.1", 0), Upstream
    ) as api:
        for server, result in ((web, 200), (api, 201)):
            server.requests = []
            server.result = result
            Thread(target=server.serve_forever, daemon=True).start()

        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            port = listener.getsockname()[1]

        env = {
            **os.environ,
            "MUSICAI_LANDING_PORT": str(port),
            "MUSICAI_WEB_PORT": str(web.server_port),
            "MUSICAI_API_PORT": str(api.server_port),
        }
        with subprocess.Popen(
            [
                "caddy", "run", "--adapter", "caddyfile", "--config",
                str(Path(__file__).with_name("Caddyfile.landing")),
            ],
            env=env,
        ) as caddy:
            try:
                deadline = monotonic() + 5
                while True:
                    try:
                        check(port, "GET", "/ready", 404)
                        break
                    except ConnectionRefusedError:
                        if caddy.poll() is not None or monotonic() > deadline:
                            raise
                        sleep(0.05)

                spoofed = {
                    "Authorization": "Bearer fixture",
                    "Cookie": "session=fixture",
                    "RSC": "1",
                    "Next-Url": "/study",
                    "X-Invoke-Path": "/study",
                    "X-Middleware-Subrequest": "middleware",
                    "X-Nextjs-Data": "1",
                }
                check(port, "GET", "/", 200, spoofed)
                forwarded = {key.lower() for key in web.requests[-1][2]}
                assert not forwarded.intersection(key.lower() for key in spoofed), forwarded
                for path in (
                    "/favicon.ico", "/study/ballade-68-99.mp4", "/study/roll.png",
                    "/study/stage.png", "/_next/static/chunks/demo.js",
                    "/_next/static/media/demo-s.p.hash.woff2",
                ):
                    check(port, "HEAD", path, 200)
                check(port, "POST", "/api/beta-requests", 201, body=b'{"fixture":true}')
                assert api.requests[0][:2] == ("POST", "/api/beta-requests")
                count_before_denials = len(web.requests), len(api.requests)

                for method, path in (
                    ("GET", "/study"), ("GET", "/studio"), ("GET", "/project/1"),
                    ("GET", "/piano/1/2"), ("GET", "/docs"), ("GET", "/openapi.json"),
                    ("GET", "/media/song.wav"), ("GET", "/api/projects"),
                    ("GET", "/api/files/song.wav"), ("GET", "/study/other.mp4"),
                    ("GET", "/api/beta-requests"), ("POST", "/"),
                    ("PUT", "/api/beta-requests"), ("POST", "/api/beta-requests/"),
                    ("POST", "/api/%62eta-requests"), ("POST", "/api/beta-requests?x=1"),
                    ("GET", "/study/../"), ("GET", "/_next/static/../study"),
                    ("GET", "/_next/static/%2e%2e/study"),
                    ("GET", "/_next/static/chunks/demo.js.map"),
                    ("GET", "/_next/data/build/study.json"), ("GET", "/?_rsc=fixture"),
                ):
                    check(port, method, path, 404)
                check(port, "GET", "/", 421, headers={"Host": "unexpected.invalid"})
                assert (len(web.requests), len(api.requests)) == count_before_denials
            finally:
                caddy.terminate()
                caddy.wait(timeout=5)

    print("Landing allowlist passed with two synthetic loopback upstreams.")


if __name__ == "__main__":
    main()
