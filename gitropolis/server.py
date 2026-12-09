"""A tiny static server, so `gitropolis serve` needs nothing but Python."""

from __future__ import annotations

import functools
import http.server
import os
import socket
import socketserver
import threading
import webbrowser


class _Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):  # keep the terminal clean
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


class Server:
    def __init__(self, directory: str, port: int = 8787):
        self.directory = directory
        self.port = port
        self.httpd = None
        self.thread = None

    def _free_port(self, start: int) -> int:
        for port in range(start, start + 40):
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
                try:
                    sock.bind(("127.0.0.1", port))
                    return port
                except OSError:
                    continue
        return start

    def start(self, open_browser: bool = True) -> str:
        handler = functools.partial(_Handler, directory=self.directory)
        self.port = self._free_port(self.port)
        self.httpd = socketserver.ThreadingTCPServer(("127.0.0.1", self.port), handler)
        self.httpd.daemon_threads = True
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()
        url = f"http://127.0.0.1:{self.port}/"
        if open_browser:
            threading.Timer(0.4, lambda: webbrowser.open(url)).start()
        return url

    def serve_forever(self) -> None:
        assert self.httpd is not None
        try:
            self.httpd.serve_forever()
        except KeyboardInterrupt:
            pass

    def stop(self) -> None:
        if self.httpd:
            self.httpd.shutdown()
            self.httpd.server_close()
