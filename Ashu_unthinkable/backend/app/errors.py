import logging

from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

logger = logging.getLogger("document_summary_assistant")


class AppError(Exception):
    """Raised anywhere in the service layer to short-circuit to a clean
    {"detail": "..."} JSON error response with the given status code.

    The detail is written for the person using the app, so it must never carry
    an exception string, a stack frame, or anything about how the service is
    configured.
    """

    def __init__(self, status_code: int, detail: str):
        self.status_code = status_code
        self.detail = detail
        super().__init__(detail)


def register_exception_handlers(app) -> None:
    @app.exception_handler(AppError)
    async def app_error_handler(request: Request, exc: AppError):
        return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(request: Request, exc: RequestValidationError):
        # FastAPI's default puts a list in `detail`; the client contract is a
        # single human-readable string, so flatten it. Only the field name and
        # pydantic's own message are used — never the submitted value.
        problems = [
            f"{'.'.join(str(p) for p in err.get('loc', ()) if p != 'body') or 'request'}: {err.get('msg', 'invalid')}"
            for err in exc.errors()
        ]
        return JSONResponse(
            status_code=400,
            content={"detail": "The request was malformed: " + "; ".join(problems[:3])},
        )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(request: Request, exc: Exception):
        # The cause goes to the server log; the client gets nothing that
        # describes the internals.
        logger.exception("unhandled error on %s", request.url.path)
        return JSONResponse(
            status_code=500,
            content={"detail": "Something went wrong on the server. Try again."},
        )
