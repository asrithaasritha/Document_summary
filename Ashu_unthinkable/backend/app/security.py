"""Transport-level protections for the API.

These are deliberately dependency-free and self-contained: the service runs as
a Vercel serverless function, so anything that needs a shared store (Redis) or
a long-lived process is not available.
"""

import time
from collections import deque
from typing import Deque, Dict

from starlette.datastructures import MutableHeaders
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

# Applied to every API response. The API only ever returns JSON, so the policy
# can be maximally restrictive — nothing should ever be loaded from it.
SECURITY_HEADERS: Dict[str, str] = {
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
    "permissions-policy": "geolocation=(), microphone=(), camera=()",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
    "cross-origin-opener-policy": "same-origin",
    # Summaries are user content; never let a shared cache hold one.
    "cache-control": "no-store",
}


class SecurityHeadersMiddleware:
    """Adds hardening headers to every response."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                for key, value in SECURITY_HEADERS.items():
                    headers[key] = value
            await send(message)

        await self.app(scope, receive, send_with_headers)


class BodySizeLimitMiddleware:
    """Rejects oversized request bodies before they are buffered.

    `Content-Length` is checked first so an obvious offender is refused without
    reading anything. A chunked request carries no length, so its body is
    drained here up to the limit and replayed to the app.
    """

    def __init__(self, app: ASGIApp, max_bytes: int) -> None:
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope.get("headers", [])}
        declared = headers.get("content-length")
        if declared is not None:
            try:
                if int(declared) > self.max_bytes:
                    await self._too_large(scope, receive, send)
                    return
            except ValueError:
                await self._too_large(scope, receive, send)
                return

        # No usable Content-Length (a chunked request), so the body is drained
        # here instead. Raising from inside `receive` does not work: FastAPI
        # wraps body-parsing failures into a 400, which would hide the real
        # reason. Buffering stops at the limit, so nothing unbounded is held.
        if declared is None:
            body = bytearray()
            more = True
            while more:
                message = await receive()
                if message["type"] != "http.request":
                    break
                body.extend(message.get("body", b""))
                if len(body) > self.max_bytes:
                    await self._too_large(scope, receive, send)
                    return
                more = message.get("more_body", False)

            replayed = False

            async def replay_receive() -> Message:
                nonlocal replayed
                if replayed:
                    return {"type": "http.disconnect"}
                replayed = True
                return {"type": "http.request", "body": bytes(body), "more_body": False}

            await self.app(scope, replay_receive, send)
            return

        await self.app(scope, receive, send)

    async def _too_large(self, scope: Scope, receive: Receive, send: Send) -> None:
        mb = self.max_bytes // (1024 * 1024)
        response = JSONResponse(
            status_code=413,
            content={
                "detail": f"That document produced more than {mb} MB of text. "
                "Try summarizing a shorter document."
            },
        )
        await response(scope, receive, send)


class RateLimitMiddleware:
    """Fixed-cost sliding window, keyed on client IP.

    State is per-instance, which on serverless means per warm container rather
    than global. That makes this a brake on casual abuse and runaway clients,
    not a guarantee. A distributed limiter belongs at the edge.
    """

    def __init__(
        self,
        app: ASGIApp,
        max_requests: int,
        window_seconds: int,
        path_prefix: str = "/api/",
        exempt_paths: tuple[str, ...] = ("/api/health",),
    ) -> None:
        self.app = app
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self.path_prefix = path_prefix
        self.exempt_paths = exempt_paths
        self._hits: Dict[str, Deque[float]] = {}

    def _client_key(self, scope: Scope) -> str:
        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope.get("headers", [])}
        # Vercel terminates TLS upstream; the first hop is the real client.
        forwarded = headers.get("x-forwarded-for")
        if forwarded:
            return forwarded.split(",")[0].strip()
        client = scope.get("client")
        return client[0] if client else "unknown"

    def _allowed(self, key: str, now: float) -> bool:
        window = self._hits.setdefault(key, deque())
        cutoff = now - self.window_seconds
        while window and window[0] < cutoff:
            window.popleft()
        if len(window) >= self.max_requests:
            return False
        window.append(now)
        # Bound memory if many distinct IPs pass through one container.
        if len(self._hits) > 2048:
            for stale_key in [k for k, v in self._hits.items() if not v or v[-1] < cutoff]:
                self._hits.pop(stale_key, None)
        return True

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = scope.get("path", "")
        if not path.startswith(self.path_prefix) or path in self.exempt_paths:
            await self.app(scope, receive, send)
            return

        if not self._allowed(self._client_key(scope), time.monotonic()):
            response = JSONResponse(
                status_code=429,
                content={
                    "detail": "Too many summaries requested. Wait a minute and try again."
                },
                headers={"retry-after": str(self.window_seconds)},
            )
            await response(scope, receive, send)
            return

        await self.app(scope, receive, send)
