# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""Deployment check for the Pattern Clipper Docker Compose stack.

Works the same in PowerShell, macOS, and Linux. Standard library only, so it
needs no install step. Run from anywhere after the stack is up:

    docker compose up --build --wait
    uv run infra/deploy_check.py                  # HTTP checks + container checks
    uv run infra/deploy_check.py --no-docker      # HTTP checks only (any deployment)
    uv run infra/deploy_check.py --base-url https://example.org --no-docker

(`python infra/deploy_check.py` also works if Python 3.10+ is installed.)

Complements the Playwright smoke test (which drives the UI) with what a browser
test cannot see: headers, caching, upload limits at each layer, cookie flags,
non-root containers, and data surviving a restart. Stops at the first failure
and exits with status 1.
"""

from __future__ import annotations

import argparse
import http.client
import json
import os
import re
import subprocess
import sys
import time
import uuid
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

REPO_ROOT = Path(__file__).resolve().parent.parent
SAMPLE_PDF = REPO_ROOT / "frontend" / "e2e" / "fixtures" / "sample-pattern.pdf"

MIB = 1024 * 1024
BACKEND_LIMIT = 100 * MIB  # product owner's limit, enforced by the backend
NGINX_LIMIT = 101 * MIB  # client_max_body_size in infra/docker/nginx.conf

# --- Output -------------------------------------------------------------------

_USE_COLOR = sys.stdout.isatty() and os.environ.get("NO_COLOR") is None
if _USE_COLOR and os.name == "nt":
    os.system("")  # noqa: S605,S607 -- switches the Windows console into ANSI color mode


def _paint(text: str, code: str) -> str:
    return f"\033[{code}m{text}\033[0m" if _USE_COLOR else text


class CheckFailedError(Exception):
    pass


passed = 0


def section(title: str) -> None:
    print(title)


def check(name: str, condition: bool, detail: str = "") -> None:
    global passed
    if not condition:
        print(f"  {_paint('FAIL', '31')} {name}")
        if detail:
            print(f"       {detail}")
        raise CheckFailedError(name)
    passed += 1
    print(f"  {_paint('ok', '32')}   {name}")


# --- HTTP -----------------------------------------------------------------------


@dataclass
class Response:
    status: int
    headers: http.client.HTTPMessage
    body: bytes

    def header(self, name: str) -> str:
        return self.headers.get(name, "")

    def all_headers(self, name: str) -> list[str]:
        return self.headers.get_all(name) or []

    def text(self) -> str:
        return self.body.decode("utf-8", errors="replace")

    def json(self) -> object:
        return json.loads(self.body)


class Client:
    def __init__(self, base_url: str) -> None:
        parts = urlsplit(base_url)
        if parts.scheme not in ("http", "https") or not parts.hostname:
            raise SystemExit(f"Not an http(s) URL: {base_url}")
        self.scheme = parts.scheme
        self.host = parts.hostname
        self.port = parts.port or (443 if parts.scheme == "https" else 80)
        self.prefix = parts.path.rstrip("/")

    def _connect(self) -> http.client.HTTPConnection:
        conn_class = (
            http.client.HTTPSConnection if self.scheme == "https" else http.client.HTTPConnection
        )
        return conn_class(self.host, self.port, timeout=300)

    def request(
        self,
        method: str,
        path: str,
        *,
        headers: dict[str, str] | None = None,
        body: bytes | Iterator[bytes] | None = None,
        length: int | None = None,
    ) -> Response:
        conn = self._connect()
        try:
            all_headers = dict(headers or {})
            if length is not None:
                all_headers["Content-Length"] = str(length)
            conn.request(method, self.prefix + path, body=body, headers=all_headers)
            resp = conn.getresponse()
            return Response(resp.status, resp.headers, resp.read())
        finally:
            conn.close()

    def get(self, path: str, cookie: str = "") -> Response:
        return self.request("GET", path, headers={"Cookie": cookie} if cookie else None)

    def post_json(self, path: str, payload: dict[str, str]) -> Response:
        return self.request(
            "POST",
            path,
            headers={"Content-Type": "application/json"},
            body=json.dumps(payload).encode(),
        )

    def headers_only(self, method: str, path: str, headers: dict[str, str]) -> Response:
        """Send just the request headers and read the reply without sending a body.

        Used to prove nginx refuses an oversized upload from its Content-Length
        header alone, before a single byte of the body arrives.
        """
        conn = self._connect()
        try:
            conn.putrequest(method, self.prefix + path)
            for key, value in headers.items():
                conn.putheader(key, value)
            conn.endheaders()
            resp = conn.getresponse()
            return Response(resp.status, resp.headers, resp.read())
        finally:
            conn.close()


def multipart_upload(
    title: str, filename: str, content: Iterator[bytes], content_length: int
) -> tuple[dict[str, str], Iterator[bytes], int]:
    """Build a streamed multipart/form-data body, so a 100 MB file never sits in memory."""
    boundary = f"----deploycheck{uuid.uuid4().hex}"
    head = (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="title"\r\n\r\n{title}\r\n'
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="file"; filename="{filename}"\r\n'
        f"Content-Type: application/pdf\r\n\r\n"
    ).encode()
    tail = f"\r\n--{boundary}--\r\n".encode()

    def chunks() -> Iterator[bytes]:
        yield head
        yield from content
        yield tail

    headers = {"Content-Type": f"multipart/form-data; boundary={boundary}"}
    return headers, chunks(), len(head) + content_length + len(tail)


def fake_pdf(size: int) -> Iterator[bytes]:
    """A PDF header followed by zeros, generated on the fly."""
    header = b"%PDF-1.7\n"
    yield header
    remaining = size - len(header)
    block = bytes(MIB)
    while remaining > 0:
        n = min(remaining, MIB)
        yield block[:n]
        remaining -= n


def session_cookie(resp: Response) -> str:
    for value in resp.all_headers("Set-Cookie"):
        if value.startswith("pc_session="):
            return value.split(";", 1)[0]
    return ""


def json_field(resp: Response, field: str) -> object:
    try:
        data = resp.json()
    except ValueError:
        return None
    return data.get(field) if isinstance(data, dict) else None


# --- Docker -------------------------------------------------------------------


def compose(*args: str) -> str:
    result = subprocess.run(  # noqa: S603 -- fixed command, no user input
        ["docker", "compose", *args],  # noqa: S607 -- docker is expected on PATH
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    return result.stdout.strip() if result.returncode == 0 else ""


def healthy_count() -> int:
    return compose("ps", "--format", "{{.Health}}").split().count("healthy")


def wait_until(predicate: Callable[[], bool], timeout_s: float = 90) -> bool:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(2)
    return False


# --- The checks ---------------------------------------------------------------


def run(base_url: str, check_docker: bool) -> None:
    api = Client(base_url)
    print(f"Checking {base_url}")

    section("Routing")
    r = api.get("/api/v1/health")
    check("API health through nginx", r.status == 200, f"got {r.status}")
    check("health reports the database ok", json_field(r, "database") == "ok", r.text()[:200])
    r = api.get("/patterns")
    check("client-side route /patterns serves the app", r.status == 200, f"got {r.status}")
    check("  ...and it is the HTML shell", '<div id="root">' in r.text())
    r = api.get("/api/v1/nope")
    check("unknown API route returns 404", r.status == 404, f"got {r.status}")
    check("  ...with the JSON error envelope", json_field(r, "code") == "not_found", r.text()[:200])

    section("Headers and caching")
    r = api.get("/")
    check("Content-Security-Policy set", bool(r.header("Content-Security-Policy")))
    check("X-Content-Type-Options: nosniff", r.header("X-Content-Type-Options") == "nosniff")
    check("X-Frame-Options: DENY", r.header("X-Frame-Options") == "DENY")
    check("nginx version hidden", r.header("Server") == "nginx", f"Server: {r.header('Server')}")
    check(
        "index.html is never cached",
        r.header("Cache-Control").startswith("no-cache"),
        f"Cache-Control: {r.header('Cache-Control')}",
    )
    asset = re.search(r'/assets/[^"]+\.js', r.text())
    check("page references a hashed JS bundle", asset is not None)
    r = api.get(asset.group(0) if asset else "/")
    check(
        "hashed assets are cached long-term",
        "max-age=31536000" in r.header("Cache-Control"),
        f"Cache-Control: {r.header('Cache-Control')}",
    )

    section("Accounts and uploads")
    user_id = f"deploy_{int(time.time())}"
    r = api.post_json(
        "/api/v1/users",
        {"username": user_id, "email": f"{user_id}@example.com", "password": "knit2purl2!"},
    )
    check("sign up returns 201", r.status == 201, f"got {r.status}: {r.text()[:200]}")
    cookie = session_cookie(r)
    raw_cookie = next((c for c in r.all_headers("Set-Cookie") if c.startswith("pc_session=")), "")
    check("session cookie is set", bool(cookie))
    check("session cookie is HttpOnly", "httponly" in raw_cookie.lower())
    check("session cookie is SameSite=Lax", "samesite=lax" in raw_cookie.lower())
    if check_docker:
        check("session cookie is Secure (production setting)", "secure" in raw_cookie.lower())

    pdf = SAMPLE_PDF.read_bytes()
    headers, body, length = multipart_upload(
        f"Deploy check {user_id}", "sample-pattern.pdf", iter([pdf]), len(pdf)
    )
    r = api.request(
        "POST", "/api/v1/patterns", headers={**headers, "Cookie": cookie}, body=body, length=length
    )
    check("upload a real PDF returns 201", r.status == 201, f"got {r.status}: {r.text()[:200]}")

    # Just over 100 MiB: nginx lets it through (101 MiB limit); the backend refuses it.
    size = BACKEND_LIMIT + 4096
    headers, body, length = multipart_upload("Too big", "too-big.pdf", fake_pdf(size), size)
    r = api.request(
        "POST", "/api/v1/patterns", headers={**headers, "Cookie": cookie}, body=body, length=length
    )
    check(
        "upload just over 100 MB is refused by the backend (413)",
        r.status == 413,
        f"got {r.status}: {r.text()[:200]}",
    )
    check("  ...with the JSON envelope", json_field(r, "code") == "file_too_large", r.text()[:200])

    # Well over: nginx refuses from the Content-Length header without reading the body.
    r = api.headers_only(
        "POST",
        "/api/v1/patterns",
        {
            "Cookie": cookie,
            "Content-Type": "application/octet-stream",
            "Content-Length": str(NGINX_LIMIT + MIB),
        },
    )
    check(
        "upload over 101 MB is refused by nginx, before the body is sent (413)",
        r.status == 413,
        f"got {r.status}: {r.text()[:200]}",
    )
    check(
        "  ...also with the JSON envelope",
        json_field(r, "code") == "file_too_large",
        r.text()[:200],
    )

    r = api.get("/api/v1/patterns", cookie=cookie)
    check("library lists her patterns", r.status == 200, f"got {r.status}")
    check("  ...exactly the one uploaded", json_field(r, "total") == 1, r.text()[:200])

    if not check_docker:
        return

    section("Containers")
    check("backend runs as non-root", compose("exec", "-T", "backend", "id", "-u") not in ("", "0"))
    check(
        "frontend runs as non-root", compose("exec", "-T", "frontend", "id", "-u") not in ("", "0")
    )
    # For an unpublished port, `docker compose port` prints nothing, ":0", or
    # "invalid IP:0" depending on the Compose version. Host port 0 means unpublished.
    backend_port = compose("port", "backend", "8000")
    check(
        "backend port 8000 is not published to the host",
        backend_port == "" or backend_port.endswith(":0"),
        f"got {backend_port!r}",
    )
    check("both services report healthy", healthy_count() == 2)

    section("Persistence")
    compose("restart", "backend", "frontend")
    check(
        "both services are healthy again after a restart", wait_until(lambda: healthy_count() == 2)
    )
    r = api.get("/api/v1/patterns", cookie=cookie)
    check("after a restart, she is still signed in", r.status == 200, f"got {r.status}")
    check("  ...and her pattern is still there", json_field(r, "total") == 1, r.text()[:200])


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument(
        "--base-url",
        default=os.environ.get("BASE_URL", "http://localhost:8080"),
        help="where the app is served (default: %(default)s, or $BASE_URL)",
    )
    parser.add_argument(
        "--no-docker",
        action="store_true",
        help="skip the container checks (use for a deployment that is not local Docker Compose)",
    )
    args = parser.parse_args()

    try:
        run(args.base_url.rstrip("/"), check_docker=not args.no_docker)
    except CheckFailedError:
        return 1
    except OSError as error:
        print(f"  {_paint('FAIL', '31')} could not reach {args.base_url}: {error}")
        print("       Is the stack running? Try: docker compose up --build --wait")
        return 1
    print(f"All {passed} checks passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
