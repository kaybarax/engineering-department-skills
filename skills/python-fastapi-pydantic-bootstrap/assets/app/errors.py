import logging
from collections.abc import Mapping
from typing import cast

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

log = logging.getLogger(__name__)
CODES = {
    400: "BAD_REQUEST",
    401: "UNAUTHENTICATED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    405: "METHOD_NOT_ALLOWED",
    409: "CONFLICT",
    413: "BODY_TOO_LARGE",
    429: "RATE_LIMITED",
    503: "UNAVAILABLE",
}


class AppError(Exception):
    def __init__(
        self,
        status: int,
        code: str,
        message: str,
        details: dict[str, object] | None = None,
        headers: Mapping[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.status, self.code, self.message = status, code, message
        self.details, self.headers = details, headers


def error_response(
    request_id: str,
    status: int,
    code: str,
    message: str,
    details: object = None,
    headers: Mapping[str, str] | None = None,
) -> JSONResponse:
    error: dict[str, object] = {"code": code, "message": message, "requestId": request_id}
    if details is not None:
        error["details"] = jsonable_encoder(details)
    return JSONResponse({"error": error}, status, headers=dict(headers or {}))


def _id(request: Request) -> str:
    return str(request.scope.get("request_id", ""))


async def _app_error(request: Request, exc: Exception) -> JSONResponse:
    exc = cast("AppError", exc)
    return error_response(_id(request), exc.status, exc.code, exc.message, exc.details, exc.headers)


async def _http_error(request: Request, exc: Exception) -> JSONResponse:
    exc = cast("HTTPException", exc)
    code = CODES.get(exc.status_code, f"HTTP_{exc.status_code}")
    return error_response(_id(request), exc.status_code, code, str(exc.detail), None, exc.headers)


async def _validation_error(request: Request, exc: Exception) -> JSONResponse:
    exc = cast("RequestValidationError", exc)
    # `input` and `ctx` are left out: they echo what the client sent, passwords included.
    fields = [{"path": ".".join(map(str, e["loc"])), "message": e["msg"]} for e in exc.errors()]
    return error_response(_id(request), 422, "VALIDATION_FAILED", "Request is not valid", {"fields": fields})


def install_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(AppError, _app_error)
    app.add_exception_handler(HTTPException, _http_error)
    app.add_exception_handler(RequestValidationError, _validation_error)
