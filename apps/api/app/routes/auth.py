from datetime import datetime, timedelta, timezone
from hashlib import sha256
from secrets import token_urlsafe
from typing import Annotated
from uuid import UUID

from requests import Session as RequestsSession

from fastapi import APIRouter, Depends, Request, Response
from google.auth.exceptions import GoogleAuthError, TransportError
from google.auth.transport.requests import Request as GoogleRequest
from google.oauth2 import id_token
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert

from ..config import settings
from ..db import db_session
from ..errors import error
from ..models import Account, Chat, DailyQuota, LoginAttempt, SessionRecord, Turn
from ..sources import delete_unused_sources, lock_source_references

router = APIRouter(prefix="/api/auth", tags=["auth"])
ATTEMPT_COOKIE = "ytchat_google_attempt"
ATTEMPT_PATH = "/api/auth/google"
SESSION_COOKIE = "ytchat_session"
SESSION_PATH = "/api"


def digest(value: str) -> str:
    return sha256(value.encode()).hexdigest()


def require_account(request: Request) -> Account:
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        with db_session() as db:
            account = db.scalar(
                select(Account).join(SessionRecord).where(
                    SessionRecord.token_hash == digest(token),
                    SessionRecord.expires_at > datetime.now(timezone.utc),
                )
            )
            if account is not None:
                return account
    raise error(401, "session_required")


CurrentAccount = Annotated[Account, Depends(require_account)]


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    display_name: str | None


class Credential(BaseModel):
    credential: str = Field(min_length=1, max_length=16384)


class GoogleTokenRequest(GoogleRequest):
    def __call__(self, *args, **kwargs):
        kwargs["timeout"] = 5
        return super().__call__(*args, **kwargs)


def verify_google(credential: str, client_id: str) -> dict:
    with RequestsSession() as session:
        request = GoogleTokenRequest(session=session)
        return id_token.verify_oauth2_token(credential, request, audience=client_id)


def cookie_options(path: str):
    return {"path": path, "httponly": True, "secure": settings().secure_cookies, "samesite": "lax"}


@router.post("/google/challenge")
def challenge(response: Response):
    config = settings()
    if not config.google_client_id:
        raise error(503, "google_unavailable")
    token, nonce = token_urlsafe(32), token_urlsafe(32)
    now = datetime.now(timezone.utc)
    with db_session() as db, db.begin():
        db.execute(delete(LoginAttempt).where(LoginAttempt.expires_at <= now))
        db.add(LoginAttempt(token_hash=digest(token), nonce=nonce, expires_at=now + timedelta(minutes=5)))
    response.set_cookie(ATTEMPT_COOKIE, token, max_age=300, **cookie_options(ATTEMPT_PATH))
    return {"nonce": nonce, "client_id": config.google_client_id}


@router.post("/google", response_model=UserResponse)
def login(body: Credential, request: Request, response: Response):
    config = settings()
    if not config.google_client_id:
        raise error(503, "google_unavailable")
    attempt = request.cookies.get(ATTEMPT_COOKIE)
    if not attempt:
        raise error(401, "invalid_google_attempt")
    try:
        claims = verify_google(body.credential, config.google_client_id)
    except TransportError:
        raise error(503, "google_unavailable") from None
    except (ValueError, GoogleAuthError):
        raise error(401, "invalid_google_credential") from None
    subject, nonce = claims.get("sub"), claims.get("nonce")
    if (not isinstance(subject, str) or not 1 <= len(subject) <= 255 or "\x00" in subject
            or not isinstance(nonce, str) or "\x00" in nonce):
        raise error(401, "invalid_google_credential")
    if config.google_allowed_subjects or config.google_allowed_emails:
        email = claims.get("email")
        allowed_email = (
            claims.get("email_verified") is True
            and isinstance(email, str)
            and email.lower() in config.google_allowed_emails
        )
        if subject not in config.google_allowed_subjects and not allowed_email:
            raise error(403, "account_not_allowed")

    now = datetime.now(timezone.utc)
    token = token_urlsafe(32)
    name = claims.get("name")
    name = name.replace("\x00", "")[:255] if isinstance(name, str) else None
    with db_session() as db, db.begin():
        consumed = db.scalar(delete(LoginAttempt).where(
            LoginAttempt.token_hash == digest(attempt),
            LoginAttempt.nonce == nonce,
            LoginAttempt.expires_at > now,
        ).returning(LoginAttempt.token_hash))
        if consumed is None:
            raise error(401, "invalid_google_attempt")
        statement = insert(Account).values(google_sub=subject, display_name=name)
        account = db.scalar(statement.on_conflict_do_update(
            index_elements=[Account.google_sub],
            set_={"display_name": statement.excluded.display_name},
        ).returning(Account))
        old_token = request.cookies.get(SESSION_COOKIE)
        if old_token:
            db.execute(delete(SessionRecord).where(SessionRecord.token_hash == digest(old_token)))
        db.add(SessionRecord(token_hash=digest(token), account_id=account.id, expires_at=now + timedelta(days=7)))

    response.set_cookie(SESSION_COOKIE, token, **cookie_options(SESSION_PATH))
    response.delete_cookie(ATTEMPT_COOKIE, **cookie_options(ATTEMPT_PATH))
    return account


@router.get("/me", response_model=UserResponse)
def me(account: CurrentAccount):
    return account


@router.delete("/me", status_code=204)
def delete_account(account: CurrentAccount):
    with db_session() as db, db.begin():
        lock_source_references(db)
        # Other chat mutations can finish before the account deletion cascades.
        db.execute(select(Chat.id).where(Chat.account_id == account.id).with_for_update()).all()
        source_ids = db.scalars(
            select(Chat.source_id).where(Chat.account_id == account.id).union(
                select(Turn.source_id).join(Chat).where(Chat.account_id == account.id)
            )
        ).all()
        db.execute(delete(Account).where(Account.id == account.id))
        db.execute(delete(DailyQuota).where(DailyQuota.scope == str(account.id)))
        delete_unused_sources(db, source_ids)
    response = Response(status_code=204)
    response.delete_cookie(SESSION_COOKIE, **cookie_options(SESSION_PATH))
    return response


@router.post("/logout", status_code=204)
def logout(request: Request):
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        with db_session() as db, db.begin():
            db.execute(delete(SessionRecord).where(SessionRecord.token_hash == digest(token)))
    response = Response(status_code=204)
    response.delete_cookie(SESSION_COOKIE, **cookie_options(SESSION_PATH))
    return response
