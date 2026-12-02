from datetime import date, datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    JSON, CheckConstraint, DateTime, ForeignKey, ForeignKeyConstraint, Index,
    String, Text, UniqueConstraint, func, text,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class Account(Base):
    __tablename__ = "accounts"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    google_sub: Mapped[str] = mapped_column(String(255), unique=True)
    display_name: Mapped[str | None] = mapped_column(String(255))


class LoginAttempt(Base):
    __tablename__ = "login_attempts"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    nonce: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class SessionRecord(Base):
    __tablename__ = "sessions"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    account_id: Mapped[UUID] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class Source(Base):
    __tablename__ = "sources"
    __table_args__ = (UniqueConstraint("video_id", "version"),)
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    video_id: Mapped[str] = mapped_column(String(11))
    version: Mapped[str] = mapped_column(String(64))
    language: Mapped[str] = mapped_column(String(50))
    kind: Mapped[str] = mapped_column(String(10))
    title: Mapped[str] = mapped_column(String(500))
    video_description: Mapped[str | None] = mapped_column(String(5000))
    published_on: Mapped[date | None]
    channel_name: Mapped[str | None] = mapped_column(String(500))
    channel_description: Mapped[str | None] = mapped_column(String(1000))
    duration: Mapped[float]
    segments: Mapped[list[dict]] = mapped_column(JSON)


class Chat(Base):
    __tablename__ = "chats"
    __table_args__ = (
        UniqueConstraint("account_id", "id"),
        Index("ix_chats_account_updated", "account_id", "updated_at", "id"),
        CheckConstraint("range_start >= 0 AND range_end > range_start"),
    )
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    account_id: Mapped[UUID] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"))
    source_id: Mapped[UUID] = mapped_column(ForeignKey("sources.id"), index=True)
    range_start: Mapped[float]
    range_end: Mapped[float]
    context_version: Mapped[int] = mapped_column(default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class Tag(Base):
    __tablename__ = "tags"
    __table_args__ = (UniqueConstraint("account_id", "id"), UniqueConstraint("account_id", "name_key"))
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    account_id: Mapped[UUID] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(40))
    name_key: Mapped[str] = mapped_column(String(120))


class ChatTag(Base):
    __tablename__ = "chat_tags"
    __table_args__ = (
        ForeignKeyConstraint(["account_id", "chat_id"], ["chats.account_id", "chats.id"], ondelete="CASCADE"),
        ForeignKeyConstraint(["account_id", "tag_id"], ["tags.account_id", "tags.id"], ondelete="CASCADE"),
        Index("ix_chat_tags_account_tag", "account_id", "tag_id"),
    )
    account_id: Mapped[UUID] = mapped_column(primary_key=True)
    chat_id: Mapped[UUID] = mapped_column(primary_key=True)
    tag_id: Mapped[UUID] = mapped_column(primary_key=True)


class SavedPrompt(Base):
    __tablename__ = "saved_prompts"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    account_id: Mapped[UUID] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(120))
    instructions: Mapped[str] = mapped_column(Text)


class Operation(Base):
    __tablename__ = "operations"
    account_id: Mapped[UUID] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), primary_key=True)
    id: Mapped[UUID] = mapped_column(primary_key=True)
    chat_id: Mapped[UUID]
    fingerprint: Mapped[str] = mapped_column(String(64))


class Turn(Base):
    __tablename__ = "turns"
    __table_args__ = (
        UniqueConstraint("chat_id", "operation_id"),
        Index("ix_turns_chat_created", "chat_id", "created_at", "id"),
        Index("uq_turns_pending_chat", "chat_id", unique=True, postgresql_where=text("status = 'pending'")),
        CheckConstraint("status IN ('pending', 'completed', 'failed')"),
    )
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    chat_id: Mapped[UUID] = mapped_column(ForeignKey("chats.id", ondelete="CASCADE"))
    operation_id: Mapped[UUID]
    source_id: Mapped[UUID] = mapped_column(ForeignKey("sources.id"), index=True)
    context_version: Mapped[int]
    range_start: Mapped[float]
    range_end: Mapped[float]
    question: Mapped[str | None] = mapped_column(Text)
    prompt_snapshot: Mapped[dict | None] = mapped_column(JSON)
    answer: Mapped[str | None] = mapped_column(Text)
    web_answer: Mapped[str | None] = mapped_column(Text)
    citations: Mapped[list[dict]] = mapped_column(JSON, default=list)
    web_sources: Mapped[list[dict]] = mapped_column(JSON, server_default=text("'[]'"))
    rag_search: Mapped[dict | None] = mapped_column(JSON)
    status: Mapped[str] = mapped_column(String(10), default="pending")
    error: Mapped[str | None] = mapped_column(String(50))
    insufficient_evidence: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class DailyQuota(Base):
    __tablename__ = "daily_quotas"
    __table_args__ = (CheckConstraint("used >= 0"),)
    day: Mapped[date] = mapped_column(primary_key=True)
    scope: Mapped[str] = mapped_column(String(36), primary_key=True)
    used: Mapped[int]


class ExtractionLease(Base):
    __tablename__ = "extraction_leases"
    slot: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    token: Mapped[UUID]
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
