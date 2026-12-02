from sqlalchemy import delete, select, text

from .models import Chat, Source, Turn


def lock_source_references(db):
    # Serialize source reuse and reference removal. Hold the lock only during SQL work.
    db.execute(text("SELECT pg_advisory_xact_lock(1498694472, 2)"))


def delete_unused_sources(db, source_ids):
    candidates = set(source_ids)
    if candidates:
        db.execute(delete(Source).where(
            Source.id.in_(candidates),
            ~select(Chat.id).where(Chat.source_id == Source.id).exists(),
            ~select(Turn.id).where(Turn.source_id == Source.id).exists(),
        ))
