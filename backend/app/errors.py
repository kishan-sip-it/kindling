"""errors.py — one error shape for every response, and a request id on each.

Body: {"error": {"code", "message", "field"}, "request_id"}.
A 500 never contains exception text; the details go to the log with the id.
"""

from __future__ import annotations

import logging
import re
import uuid
from typing import Any, get_args

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic_core.core_schema import ErrorType
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

logger = logging.getLogger("kindling")

REQUEST_ID_HEADER = "X-Request-ID"
INTERNAL_MESSAGE = "Something went wrong on our side. Try again. If it keeps happening, quote this id."

_INCOMING_ID = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
_BUILTIN_PYDANTIC_TYPES = frozenset(get_args(ErrorType))
_LOCATION_ROOTS = {"body", "query", "path", "header", "cookie"}
_STATUS_CODES = {
    400: "bad_request",
    401: "not_authenticated",
    403: "forbidden",
    404: "not_found",
    405: "method_not_allowed",
    409: "conflict",
    413: "too_large",
    422: "validation_error",
    429: "rate_limited",
    503: "unavailable",
}


class AppError(Exception):
    """Raise from services/routers for an expected failure with a stable code."""

    def __init__(
        self,
        status: int,
        code: str,
        message: str,
        field: str | None = None,
        headers: dict[str, str] | None = None,
    ):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.field = field
        self.headers = headers


def get_request_id(request: Request) -> str:
    rid = getattr(request.state, "request_id", None)
    if not rid:
        rid = uuid.uuid4().hex
        request.state.request_id = rid
    return rid


def error_response(
    request: Request,
    status: int,
    code: str,
    message: str,
    field: str | None = None,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    rid = get_request_id(request)
    return JSONResponse(
        status_code=status,
        content={"error": {"code": code, "message": message, "field": field}, "request_id": rid},
        headers={**(headers or {}), REQUEST_ID_HEADER: rid},
    )


class RequestIdMiddleware:
    """Pure ASGI middleware: reuse a sane incoming X-Request-ID or make one,
    store it on request.state and echo it on every response it sees.
    Responses built by Starlette's ServerErrorMiddleware (500s) bypass this,
    so the 500 handler sets the header itself."""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        incoming = ""
        for name, value in scope.get("headers", []):
            if name == b"x-request-id":
                incoming = value.decode("latin-1")
                break
        rid = incoming if _INCOMING_ID.match(incoming) else uuid.uuid4().hex
        scope.setdefault("state", {})["request_id"] = rid

        async def send_with_id(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = [(k, v) for k, v in message.get("headers", []) if k.lower() != b"x-request-id"]
                headers.append((b"x-request-id", rid.encode("latin-1")))
                message["headers"] = headers
            await send(message)

        await self.app(scope, receive, send_with_id)


def _validation_field(loc: tuple[Any, ...] | list[Any]) -> str | None:
    names = [str(part) for part in loc if isinstance(part, str)]
    if not names:
        return None
    if len(names) == 1 and names[0] in _LOCATION_ROOTS:
        return None
    return names[-1]


async def _app_error_handler(request: Request, exc: AppError) -> JSONResponse:
    return error_response(request, exc.status, exc.code, exc.message, exc.field, headers=exc.headers)


async def _validation_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    errors = exc.errors()
    first = errors[0] if errors else {}
    err_type = first.get("type", "")
    code = err_type if err_type and err_type not in _BUILTIN_PYDANTIC_TYPES else "validation_error"
    message = first.get("msg") or "Check the highlighted field."
    return error_response(request, 422, code, message, _validation_field(first.get("loc", ())))


async def _http_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
    code = _STATUS_CODES.get(exc.status_code, "error")
    detail = exc.detail
    field = None
    if isinstance(detail, dict):
        code = detail.get("code", code)
        field = detail.get("field")
        message = detail.get("message") or code
    else:
        message = str(detail) if detail else code
    return error_response(request, exc.status_code, code, message, field, headers=getattr(exc, "headers", None))


async def _unhandled_handler(request: Request, exc: Exception) -> JSONResponse:
    rid = get_request_id(request)
    logger.exception("Unhandled error request_id=%s %s %s", rid, request.method, request.url.path)
    return error_response(request, 500, "internal", INTERNAL_MESSAGE)


def install_error_handlers(app: FastAPI) -> None:
    app.add_middleware(RequestIdMiddleware)
    app.add_exception_handler(AppError, _app_error_handler)
    app.add_exception_handler(RequestValidationError, _validation_handler)
    app.add_exception_handler(StarletteHTTPException, _http_handler)
    app.add_exception_handler(Exception, _unhandled_handler)
