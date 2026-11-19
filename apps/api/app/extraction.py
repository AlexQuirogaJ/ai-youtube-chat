from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from sqlalchemy import delete
from sqlalchemy.dialects.postgresql import insert

from .config import settings
from .db import db_session
from .errors import error
from .models import ExtractionLease


@contextmanager
def extraction_slot():
    config = settings()
    token = uuid4()
    now = datetime.now(timezone.utc)
    slot = None
    with db_session() as db, db.begin():
        for number in range(config.max_concurrent_extractions):
            statement = insert(ExtractionLease).values(
                slot=number, token=token, expires_at=now + timedelta(seconds=config.transcript_timeout + 10)
            )
            slot = db.scalar(statement.on_conflict_do_update(
                index_elements=[ExtractionLease.slot],
                set_={"token": token, "expires_at": statement.excluded.expires_at},
                where=ExtractionLease.expires_at <= now,
            ).returning(ExtractionLease.slot))
            if slot is not None:
                break
        if slot is None:
            raise error(429, "transcript_busy")
    try:
        yield
    finally:
        with db_session() as db, db.begin():
            db.execute(delete(ExtractionLease).where(
                ExtractionLease.slot == slot, ExtractionLease.token == token
            ))
