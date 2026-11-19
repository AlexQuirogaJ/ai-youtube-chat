import logging

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from starlette.datastructures import Headers, MutableHeaders

from .config import settings
from .db import DatabaseConfigurationError, db_session
from .routes import auth, chats, turns

log = logging.getLogger(__name__)
MAX_BODY_BYTES = 96 * 1024


class ApiRequests:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or not scope["path"].startswith("/api/"):
            await self.app(scope, receive, send)
            return

        async def no_store(message):
            if message["type"] == "http.response.start":
                MutableHeaders(scope=message)["Cache-Control"] = "no-store"
            await send(message)

        if scope["method"] in {"POST", "PUT", "PATCH", "DELETE"}:
            if Headers(scope=scope).get("origin") != settings().web_origin:
                await JSONResponse({"detail": {"code": "invalid_origin"}}, 403)(scope, receive, no_store)
                return
            body = bytearray()
            while True:
                event = await receive()
                if event["type"] == "http.disconnect":
                    return
                chunk = event.get("body", b"")
                if len(body) + len(chunk) > MAX_BODY_BYTES:
                    await JSONResponse({"detail": {"code": "body_too_large"}}, 413)(scope, receive, no_store)
                    return
                body.extend(chunk)
                if not event.get("more_body"):
                    break

            first = True

            async def bounded_receive():
                nonlocal first
                if first:
                    first = False
                    return {"type": "http.request", "body": bytes(body), "more_body": False}
                return await receive()

            await self.app(scope, bounded_receive, no_store)
            return

        await self.app(scope, receive, no_store)


app = FastAPI(title="YT Chat API", docs_url="/api/docs", openapi_url="/api/openapi.json", redoc_url=None)
app.add_middleware(ApiRequests)
app.include_router(auth.router)
app.include_router(chats.router)
app.include_router(turns.router)


@app.exception_handler(RequestValidationError)
async def invalid_request(_request: Request, exc: RequestValidationError):
    fields = [{"location": item["loc"], "type": item["type"]} for item in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": {"code": "invalid_request", "fields": fields}})


@app.exception_handler(DatabaseConfigurationError)
@app.exception_handler(SQLAlchemyError)
@app.exception_handler(BotoCoreError)
@app.exception_handler(ClientError)
async def service_error(_request: Request, exc: Exception):
    log.warning("Backend dependency failed (%s)", type(exc).__name__)
    return JSONResponse(status_code=503, content={"detail": {"code": "service_unavailable"}})


@app.get("/api/health", tags=["system"])
def health():
    return {"status": "ok"}


@app.get("/api/ready", tags=["system"])
def readiness():
    with db_session() as db:
        db.execute(text("SELECT 1"))
    return {"status": "ok"}
