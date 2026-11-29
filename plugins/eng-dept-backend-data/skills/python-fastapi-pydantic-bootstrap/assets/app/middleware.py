import logging
import re
import time
import uuid

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.errors import error_response
from app.logs import request_id_var

log = logging.getLogger(__name__)
WELL_FORMED = re.compile(r"[\w-]{8,128}", re.ASCII)


class RequestContext:
    """Request ID, request line, body limit and last-resort error handler.

    Plain ASGI on purpose: BaseHTTPMiddleware buffers streams and breaks context variables.
    """

    def __init__(self, app: ASGIApp, max_body_bytes: int) -> None:
        self.app, self.max_body_bytes = app, max_body_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = dict(scope["headers"])
        supplied = headers.get(b"x-request-id", b"").decode("latin-1")
        # A malformed ID is replaced, so log lines cannot be forged.
        request_id = supplied if WELL_FORMED.fullmatch(supplied) else str(uuid.uuid4())
        scope["request_id"] = request_id
        token = request_id_var.set(request_id)
        began = time.perf_counter()
        started = False
        status = 500
        size = 0

        async def tagged_send(message: Message) -> None:
            nonlocal started, status
            if message["type"] == "http.response.start":
                started = True
                status = message["status"]
                message["headers"] = [*message["headers"], (b"x-request-id", request_id.encode())]
            await send(message)

        async def limited_receive() -> Message:
            nonlocal size
            message = await receive()
            size += len(message.get("body", b""))
            if size > self.max_body_bytes:  # also holds for chunked bodies
                raise _TooLarge
            return message

        declared = headers.get(b"content-length", b"0")
        try:
            if declared.isdigit() and int(declared) > self.max_body_bytes:
                raise _TooLarge
            await self.app(scope, limited_receive, tagged_send)
        except _TooLarge:
            if not started:
                response = error_response(request_id, 413, "BODY_TOO_LARGE", "Body too large")
                await response(scope, receive, tagged_send)
        except Exception:
            log.exception("unhandled error")
            if started:
                raise  # headers are gone; let the server close the connection
            response = error_response(request_id, 500, "INTERNAL", "Internal error")
            await response(scope, receive, tagged_send)
        finally:
            # The route pattern, never the path: paths carry tokens.
            route = getattr(scope.get("route"), "path", "unmatched")
            fields = {
                "method": scope["method"],
                "route": route,
                "status": status,
                "durationMs": round((time.perf_counter() - began) * 1000),
            }
            log.log(logging.ERROR if status >= 500 else logging.INFO, "request", extra={"fields": fields})
            request_id_var.reset(token)


class _TooLarge(BaseException):
    """BaseException so FastAPI's body parser does not turn it into a 400."""
