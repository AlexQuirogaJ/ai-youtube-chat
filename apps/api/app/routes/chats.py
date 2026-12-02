from datetime import datetime, timezone
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Query, Response
from pydantic import BaseModel, ConfigDict, Field, FiniteFloat, StringConstraints, field_validator, model_validator
from sqlalchemy import delete, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import defer

from ..db import db_session
from ..errors import error
from ..extraction import extraction_slot
from ..models import Chat, ChatTag, SavedPrompt, Source, Tag, Turn
from ..sources import delete_unused_sources, lock_source_references
from ..transcripts import list_subtitle_tracks, load_transcript, video_id
from .auth import CurrentAccount

router = APIRouter(prefix="/api", tags=["history"])
PageLimit = Annotated[int, Query(ge=1, le=100)]
PageOffset = Annotated[int, Query(ge=0, le=100_000)]
TagName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
Tags = Annotated[list[TagName], Field(max_length=20)]


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    @field_validator("*")
    @classmethod
    def reject_null_characters(cls, value):
        values = value if isinstance(value, list) else [value]
        if any(isinstance(item, str) and "\x00" in item for item in values):
            raise ValueError("null characters are not allowed")
        return value


class NewChat(Body):
    url: str = Field(min_length=1, max_length=2048)


class Range(Body):
    start: FiniteFloat = Field(ge=0)
    end: FiniteFloat = Field(gt=0)

    @model_validator(mode="after")
    def validate_range(self):
        if self.end <= self.start:
            raise ValueError("end must be greater than start")
        return self


class ChatTags(Body):
    tags: Tags


class SubtitleSelection(Body):
    language: str = Field(max_length=50, pattern=r"^[A-Za-z0-9][A-Za-z0-9_-]*$")
    kind: Literal["manual", "automatic"]


class PromptInput(Body):
    title: str = Field(min_length=1, max_length=120)
    instructions: str = Field(min_length=1, max_length=12_000)


def owned_chat(db, account_id, chat_id, *, lock=False):
    statement = (
        select(Chat, Source)
        .join(Source)
        .options(defer(Source.segments))
        .where(Chat.id == chat_id, Chat.account_id == account_id)
    )
    if lock:
        statement = statement.with_for_update(of=Chat)
    row = db.execute(statement).one_or_none()
    if row is None:
        raise error(404, "chat_not_found")
    return row


def expire_pending(db, chat_id):
    db.execute(update(Turn).where(
        Turn.chat_id == chat_id, Turn.status == "pending", Turn.expires_at <= datetime.now(timezone.utc)
    ).values(status="failed", error="generation_interrupted"))


def ensure_idle(db, chat_id):
    expire_pending(db, chat_id)
    if db.scalar(select(Turn.id).where(Turn.chat_id == chat_id, Turn.status == "pending")):
        raise error(409, "generation_pending")


def chat_tags(db, account_id, chat_ids):
    rows = db.execute(
        select(ChatTag.chat_id, Tag.id, Tag.name)
        .join(Tag, (Tag.id == ChatTag.tag_id) & (Tag.account_id == ChatTag.account_id))
        .where(ChatTag.account_id == account_id, ChatTag.chat_id.in_(chat_ids))
        .order_by(Tag.name_key)
    )
    result = {}
    for chat_id, tag_id, name in rows:
        result.setdefault(chat_id, []).append({"id": tag_id, "name": name})
    return result


def show_chat(chat, source, tags, subtitle_tracks=None):
    result = {
        "id": chat.id, "video_id": source.video_id, "title": source.title,
        "channel_name": source.channel_name, "video_description": source.video_description,
        "published_on": source.published_on,
        "duration": source.duration, "range": {"start": chat.range_start, "end": chat.range_end},
        "source_version": source.version, "language": source.language, "subtitle_kind": source.kind,
        "context_version": chat.context_version, "tags": tags,
        "created_at": chat.created_at, "updated_at": chat.updated_at,
    }
    if subtitle_tracks is not None:
        result["subtitle_tracks"] = subtitle_tracks
    return result


def store_source(db, source_data):
    values = {key: value for key, value in source_data.items() if key != "subtitle_tracks"}
    db.execute(insert(Source).values(**values).on_conflict_do_nothing(
        index_elements=[Source.video_id, Source.version]
    ))
    if values.get("published_on"):
        fill_video_metadata(db, values["video_id"], {"published_on": values["published_on"]})
    return db.scalar(select(Source).options(defer(Source.segments)).where(
        Source.video_id == values["video_id"], Source.version == values["version"]
    ))


def page(items, limit, offset):
    return {"items": items[:limit], "next_offset": offset + limit if len(items) > limit else None}


@router.post("/chats", status_code=201)
def create_chat(body: NewChat, account: CurrentAccount):
    identifier = video_id(body.url)
    with extraction_slot():
        source_data = load_transcript(identifier)
    with db_session() as db, db.begin():
        lock_source_references(db)
        source = store_source(db, source_data)
        chat = Chat(account_id=account.id, source_id=source.id, range_start=0, range_end=source.duration)
        db.add(chat)
        db.flush()
        return show_chat(chat, source, [], source_data.get("subtitle_tracks"))


@router.get("/chats")
def list_chats(
    account: CurrentAccount, limit: PageLimit = 30, offset: PageOffset = 0,
    tag_id: Annotated[list[UUID] | None, Query(max_length=20)] = None,
):
    with db_session() as db:
        statement = (
            select(Chat, Source).join(Source).options(defer(Source.segments))
            .where(Chat.account_id == account.id)
            .order_by(Chat.updated_at.desc(), Chat.id.desc()).limit(limit + 1).offset(offset)
        )
        if tag_id:
            statement = statement.where(select(ChatTag.chat_id).where(
                ChatTag.account_id == account.id, ChatTag.chat_id == Chat.id, ChatTag.tag_id.in_(tag_id)
            ).exists())
        rows = db.execute(statement).all()
        tags = chat_tags(db, account.id, [chat.id for chat, _ in rows])
        return page([show_chat(chat, source, tags.get(chat.id, [])) for chat, source in rows], limit, offset)


@router.get("/chats/{chat_id}")
def get_chat(chat_id: UUID, account: CurrentAccount):
    with db_session() as db:
        chat, source = owned_chat(db, account.id, chat_id)
        return show_chat(chat, source, chat_tags(db, account.id, [chat.id]).get(chat.id, []))


@router.get("/chats/{chat_id}/subtitles")
def get_subtitle_tracks(chat_id: UUID, account: CurrentAccount, include_video_metadata: bool = False):
    with db_session() as db:
        _, source = owned_chat(db, account.id, chat_id)
        identifier = source.video_id
        missing_metadata = None in (source.video_description, source.channel_name, source.published_on)
    with extraction_slot():
        if not include_video_metadata:
            return list_subtitle_tracks(identifier)
        details = list_subtitle_tracks(identifier, include_video_metadata=True)
    if missing_metadata and any(value for key, value in details.items() if key != "tracks"):
        with db_session() as db, db.begin():
            fill_video_metadata(db, identifier, details)
    return details


def fill_video_metadata(db, identifier, details):
    for column in (Source.video_description, Source.channel_name, Source.published_on):
        value = details.get(column.key)
        if value:
            db.execute(update(Source).where(Source.video_id == identifier, column.is_(None)).values({column: value}))


def update_subtitles(chat_id: UUID, account_id: UUID, selection: tuple[str, str] | None = None):
    refresh = selection is None
    with db_session() as db, db.begin():
        chat, source = owned_chat(db, account_id, chat_id, lock=True)
        language = source.language.removesuffix("-orig") if source.kind == "automatic" else source.language
        active = (language, source.kind)
        if refresh:
            selection = active
        elif selection == active:
            return show_chat(chat, source, chat_tags(db, account_id, [chat.id]).get(chat.id, []))
        ensure_idle(db, chat.id)
        identifier = source.video_id
        previous_source_id = source.id

    with extraction_slot():
        source_data = load_transcript(identifier, selection)

    with db_session() as db, db.begin():
        lock_source_references(db)
        chat, previous = owned_chat(db, account_id, chat_id, lock=True)
        ensure_idle(db, chat.id)
        if refresh and previous.id != previous_source_id:
            raise error(409, "context_changed", context_version=chat.context_version)
        if previous.published_on and not source_data.get("published_on"):
            source_data = {**source_data, "published_on": previous.published_on}
        source = store_source(db, source_data)
        if source.id != previous.id:
            full_video = (chat.range_start, chat.range_end) == (0, previous.duration)
            if full_video or chat.range_start >= source.duration:
                chat.range_start, chat.range_end = 0, source.duration
            else:
                chat.range_end = min(chat.range_end, source.duration)
            chat.source_id = source.id
            chat.context_version += 1
            chat.updated_at = datetime.now(timezone.utc)
            db.flush()
            delete_unused_sources(db, [previous.id])
        tags = chat_tags(db, account_id, [chat.id]).get(chat.id, [])
        return show_chat(chat, source, tags, source_data.get("subtitle_tracks"))


@router.patch("/chats/{chat_id}/subtitles")
def set_subtitle_track(chat_id: UUID, body: SubtitleSelection, account: CurrentAccount):
    return update_subtitles(chat_id, account.id, (body.language, body.kind))


@router.post("/chats/{chat_id}/subtitles/refresh")
def refresh_subtitles(chat_id: UUID, account: CurrentAccount):
    return update_subtitles(chat_id, account.id)


@router.patch("/chats/{chat_id}/range")
def set_range(chat_id: UUID, body: Range, account: CurrentAccount):
    with db_session() as db, db.begin():
        chat, source = owned_chat(db, account.id, chat_id, lock=True)
        ensure_idle(db, chat.id)
        if body.end > source.duration:
            raise error(422, "invalid_range", duration=source.duration)
        if (chat.range_start, chat.range_end) != (body.start, body.end):
            chat.range_start, chat.range_end = body.start, body.end
            chat.context_version += 1
            chat.updated_at = datetime.now(timezone.utc)
        return show_chat(chat, source, chat_tags(db, account.id, [chat.id]).get(chat.id, []))


@router.get("/tags")
def list_tags(account: CurrentAccount, limit: PageLimit = 50, offset: PageOffset = 0):
    with db_session() as db:
        tags = db.scalars(select(Tag).where(Tag.account_id == account.id)
                          .order_by(Tag.name_key, Tag.id).limit(limit + 1).offset(offset))
        return page([{"id": tag.id, "name": tag.name} for tag in tags], limit, offset)


@router.put("/chats/{chat_id}/tags")
def replace_tags(chat_id: UUID, body: ChatTags, account: CurrentAccount):
    names = {name.casefold(): name for name in body.tags}
    with db_session() as db, db.begin():
        chat, source = owned_chat(db, account.id, chat_id, lock=True)
        db.execute(delete(ChatTag).where(ChatTag.account_id == account.id, ChatTag.chat_id == chat.id))
        for key in sorted(names):
            db.execute(insert(Tag).values(account_id=account.id, name=names[key], name_key=key)
                       .on_conflict_do_nothing(index_elements=[Tag.account_id, Tag.name_key]))
        tags = db.scalars(select(Tag).where(Tag.account_id == account.id, Tag.name_key.in_(names))
                          .order_by(Tag.name_key)).all()
        db.add_all(ChatTag(account_id=account.id, chat_id=chat.id, tag_id=tag.id) for tag in tags)
        chat.updated_at = datetime.now(timezone.utc)
        return show_chat(chat, source, [{"id": tag.id, "name": tag.name} for tag in tags])


def timestamp(seconds: float):
    value = round(seconds * 1000)
    hours, rest = divmod(value, 3_600_000)
    minutes, rest = divmod(rest, 60_000)
    seconds, milliseconds = divmod(rest, 1000)
    return f"{hours:02d}:{minutes:02d}:{seconds:02d}.{milliseconds:03d}"


@router.get("/chats/{chat_id}/transcript")
def get_transcript(chat_id: UUID, account: CurrentAccount, download: bool = False):
    with db_session() as db:
        _, source = owned_chat(db, account.id, chat_id)
        if download:
            lines = [
                f'{timestamp(segment["start"])} - {timestamp(segment["end"])}  {segment["text"]}'
                for segment in source.segments
            ]
            return Response(
                "\n".join(lines) + "\n", media_type="text/plain",
                headers={"Content-Disposition": f'attachment; filename="{source.video_id}.txt"'},
            )
        return {"scope": "full_video", "video_id": source.video_id, "source_version": source.version,
                "language": source.language, "subtitle_kind": source.kind, "segments": source.segments}


@router.delete("/chats/{chat_id}", status_code=204)
def delete_chat(chat_id: UUID, account: CurrentAccount):
    with db_session() as db, db.begin():
        lock_source_references(db)
        chat, _ = owned_chat(db, account.id, chat_id, lock=True)
        ensure_idle(db, chat.id)
        source_ids = db.scalars(select(Turn.source_id).where(Turn.chat_id == chat.id).distinct()).all()
        source_ids.append(chat.source_id)
        db.delete(chat)
        db.flush()
        delete_unused_sources(db, source_ids)


@router.delete("/chats/{chat_id}/turns", status_code=204)
def clear_turns(chat_id: UUID, account: CurrentAccount):
    with db_session() as db, db.begin():
        lock_source_references(db)
        chat, _ = owned_chat(db, account.id, chat_id, lock=True)
        ensure_idle(db, chat.id)
        source_ids = db.scalars(delete(Turn).where(Turn.chat_id == chat.id).returning(Turn.source_id)).all()
        delete_unused_sources(db, source_ids)
        chat.context_version += 1
        chat.updated_at = datetime.now(timezone.utc)


def owned_prompt(db, account_id, prompt_id):
    prompt = db.scalar(select(SavedPrompt).where(SavedPrompt.id == prompt_id, SavedPrompt.account_id == account_id))
    if prompt is None:
        raise error(404, "prompt_not_found")
    return prompt


def show_prompt(prompt):
    return {"id": prompt.id, "title": prompt.title, "instructions": prompt.instructions}


@router.get("/prompts")
def list_prompts(
    account: CurrentAccount, limit: PageLimit = 30, offset: PageOffset = 0,
    q: Annotated[str, Query(max_length=120)] = "",
):
    with db_session() as db:
        statement = select(SavedPrompt).where(SavedPrompt.account_id == account.id)
        if q.strip():
            statement = statement.where(SavedPrompt.title.icontains(q.strip(), autoescape=True))
        prompts = db.scalars(statement.order_by(SavedPrompt.title, SavedPrompt.id).limit(limit + 1).offset(offset))
        return page([show_prompt(prompt) for prompt in prompts], limit, offset)


@router.post("/prompts", status_code=201)
def create_prompt(body: PromptInput, account: CurrentAccount):
    with db_session() as db, db.begin():
        prompt = SavedPrompt(account_id=account.id, **body.model_dump())
        db.add(prompt)
        db.flush()
        return show_prompt(prompt)


@router.get("/prompts/{prompt_id}")
def get_prompt(prompt_id: UUID, account: CurrentAccount):
    with db_session() as db:
        return show_prompt(owned_prompt(db, account.id, prompt_id))


@router.put("/prompts/{prompt_id}")
def replace_prompt(prompt_id: UUID, body: PromptInput, account: CurrentAccount):
    with db_session() as db, db.begin():
        prompt = owned_prompt(db, account.id, prompt_id)
        prompt.title, prompt.instructions = body.title, body.instructions
        return show_prompt(prompt)


@router.delete("/prompts/{prompt_id}", status_code=204)
def delete_prompt(prompt_id: UUID, account: CurrentAccount):
    with db_session() as db, db.begin():
        db.delete(owned_prompt(db, account.id, prompt_id))
