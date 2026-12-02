import hashlib
import json
from datetime import datetime, time, timedelta, timezone
from uuid import UUID

from fastapi import APIRouter, Response
from pydantic import Field, model_validator
from sqlalchemy import delete, func, select, text, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import defer

from ..citation_excerpts import citation_excerpt
from ..config import settings
from ..db import db_session
from ..errors import error
from ..generation import (
    GeneratedTurn, ModelFailure, ModelReply, answer_without_citations, build_messages, generate,
    input_token_bound, provider_key, rewrite_rag_query, verified_citations,
)
from ..models import DailyQuota, Operation, Source, Turn
from ..rag import retrieve
from ..sources import delete_unused_sources, lock_source_references
from .auth import CurrentAccount
from .chats import Body, PageLimit, PageOffset, ensure_idle, expire_pending, owned_chat, owned_prompt, page

router = APIRouter(prefix="/api", tags=["generation"])


class TurnInput(Body):
    operation_id: UUID
    question: str | None = Field(default=None, max_length=8_000)
    prompt_id: UUID | None = None
    context_version: int = Field(ge=1)
    allow_external_knowledge: bool = Field(default=False, strict=True)
    use_rag: bool = Field(default=False, strict=True)

    @model_validator(mode="after")
    def require_input(self):
        if not self.question and self.prompt_id is None:
            raise ValueError("a question or saved prompt is required")
        if self.prompt_id and len(self.question or "") > 2_000:
            raise ValueError("the complement to a saved prompt is too long")
        return self


def reset_time(day):
    return datetime.combine(day + timedelta(days=1), time.min, timezone.utc).isoformat()


def reserve_quota(db, account_id, day):
    config = settings()
    for scope, maximum in (("global", config.daily_global_requests), (str(account_id), config.daily_user_requests)):
        statement = insert(DailyQuota).values(day=day, scope=scope, used=1)
        reserved = db.scalar(statement.on_conflict_do_update(
            index_elements=[DailyQuota.day, DailyQuota.scope],
            set_={"used": DailyQuota.used + 1}, where=DailyQuota.used < maximum,
        ).returning(DailyQuota.used))
        if reserved is None:
            raise error(429, "global_quota_exhausted" if scope == "global" else "user_quota_exhausted",
                        reset_at=reset_time(day))


def fit_rag_context(ranked, build, history, web_history, include_web, max_tokens):
    def prepare(segments):
        evidence = sorted(segments, key=lambda cue: (cue["start"], cue["id"]))
        messages = build(history, segments=evidence)
        web_messages = build(web_history, web=True, segments=evidence) if include_web else None
        return evidence, messages, web_messages

    def fits(context):
        _, messages, web_messages = context
        return input_token_bound(messages) <= max_tokens and (
            web_messages is None or input_token_bound(web_messages) <= max_tokens
        )

    complete = prepare(ranked)
    if fits(complete):
        return complete

    accepted = prepare([])
    for segment in ranked:
        candidate = prepare([*accepted[0], segment])
        if fits(candidate):
            accepted = candidate
    if not accepted[0]:
        raise ModelFailure("rag_context_too_large")
    return accepted


def show_turn(turn, source):
    citations = []
    for citation in turn.citations:
        if "excerpt" in citation:
            citations.append(citation)
        else:
            excerpt = citation_excerpt(citation, source.segments, source.language)
            citations.append({**citation, "excerpt": excerpt} if excerpt != citation["text"] else citation)
    rag_search = None
    if turn.rag_search is not None:
        selected_ids = turn.rag_search["subtitle_ids"]
        segments_by_id = {segment["id"]: segment for segment in source.segments} if selected_ids else {}
        rag_search = {
            "query": turn.rag_search["query"],
            "segments": [segments_by_id[subtitle_id] for subtitle_id in selected_ids],
        }
    return {
        "id": turn.id, "operation_id": turn.operation_id, "question": turn.question,
        "prompt": turn.prompt_snapshot, "answer": turn.answer, "citations": citations,
        "web_answer": turn.web_answer, "web_sources": turn.web_sources, "rag_search": rag_search,
        "source_version": source.version, "video_id": source.video_id,
        "language": source.language, "subtitle_kind": source.kind,
        "range": {"start": turn.range_start, "end": turn.range_end},
        "context_version": turn.context_version, "status": turn.status, "error": turn.error,
        "insufficient_evidence": turn.insufficient_evidence, "created_at": turn.created_at,
    }


def find_turn(db, chat_id, operation_id):
    turn = db.scalar(select(Turn).where(Turn.chat_id == chat_id, Turn.operation_id == operation_id))
    if turn is None:
        raise error(410, "turn_removed")
    return turn


def use_existing(db, existing, chat, fingerprint, response):
    if existing.chat_id != chat.id or existing.fingerprint != fingerprint:
        raise error(409, "operation_conflict")
    expire_pending(db, chat.id)
    turn = find_turn(db, chat.id, existing.id)
    response.status_code = 202 if turn.status == "pending" else 200
    return show_turn(turn, db.get(Source, turn.source_id, options=[defer(Source.segments)]))


@router.get("/usage")
def usage(account: CurrentAccount):
    config = settings()
    day = datetime.now(timezone.utc).date()
    scopes = ("global", str(account.id))
    with db_session() as db:
        used = dict(db.execute(select(DailyQuota.scope, DailyQuota.used).where(
            DailyQuota.day == day, DailyQuota.scope.in_(scopes)
        )).all())
    return {
        "reset_at": reset_time(day), "user_used": used.get(scopes[1], 0), "global_used": used.get(scopes[0], 0),
        "daily_user_limit": config.daily_user_requests, "daily_global_limit": config.daily_global_requests,
        "max_context_tokens": config.max_context_tokens, "max_output_tokens": config.max_output_tokens,
    }


@router.get("/chats/{chat_id}/turns")
def list_turns(chat_id: UUID, account: CurrentAccount, limit: PageLimit = 30, offset: PageOffset = 0):
    with db_session() as db, db.begin():
        chat, _ = owned_chat(db, account.id, chat_id)
        expire_pending(db, chat.id)
        turns = db.execute(select(Turn, Source).join(Source).options(defer(Source.segments))
                          .where(Turn.chat_id == chat.id)
                          .order_by(Turn.created_at.desc(), Turn.id.desc()).limit(limit + 1).offset(offset))
        return page([show_turn(turn, source) for turn, source in turns], limit, offset)


@router.delete("/chats/{chat_id}/turns/{turn_id}", status_code=204)
def delete_turn(chat_id: UUID, turn_id: UUID, account: CurrentAccount):
    with db_session() as db, db.begin():
        lock_source_references(db)
        chat, _ = owned_chat(db, account.id, chat_id, lock=True)
        ensure_idle(db, chat.id)
        source_ids = db.scalars(
            delete(Turn).where(Turn.chat_id == chat.id, Turn.id == turn_id).returning(Turn.source_id)
        ).all()
        delete_unused_sources(db, source_ids)


@router.get("/chats/{chat_id}/operations/{operation_id}")
def get_operation(chat_id: UUID, operation_id: UUID, account: CurrentAccount, response: Response):
    with db_session() as db, db.begin():
        chat, _ = owned_chat(db, account.id, chat_id)
        operation = db.get(Operation, (account.id, operation_id))
        if operation is None or operation.chat_id != chat.id:
            raise error(404, "operation_not_found")
        expire_pending(db, chat.id)
        turn = find_turn(db, chat.id, operation_id)
        response.status_code = 202 if turn.status == "pending" else 200
        return show_turn(turn, db.get(Source, turn.source_id, options=[defer(Source.segments)]))


@router.post("/chats/{chat_id}/turns", status_code=201)
def create_turn(chat_id: UUID, body: TurnInput, account: CurrentAccount, response: Response):
    config = settings()
    # Keep fingerprints for existing operations valid across upgrades.
    excluded = {name for name in ("allow_external_knowledge", "use_rag") if not getattr(body, name)}
    fingerprint = hashlib.sha256(body.model_dump_json(exclude=excluded).encode()).hexdigest()
    with db_session() as db, db.begin():
        chat, source = owned_chat(db, account.id, chat_id, lock=True)
        existing = db.get(Operation, (account.id, body.operation_id))
        if existing is not None:
            return use_existing(db, existing, chat, fingerprint, response)

        ensure_idle(db, chat.id)
        if body.context_version != chat.context_version:
            raise error(409, "context_changed", context_version=chat.context_version)
        evidence = [segment for segment in source.segments
                    if segment["start"] >= chat.range_start and segment["end"] <= chat.range_end]
        if not evidence and not body.allow_external_knowledge:
            raise error(422, "range_has_no_subtitles")
        snapshot = None
        if body.prompt_id:
            prompt = owned_prompt(db, account.id, body.prompt_id)
            snapshot = {"title": prompt.title, "instructions": prompt.instructions, "complement": body.question}
        use_rag = body.use_rag and bool(evidence)
        if use_rag and not config.gemini_api_key:
            raise error(503, "rag_unavailable")

        prior = db.execute(select(Turn.question, Turn.prompt_snapshot, Turn.answer, Turn.citations,
                                  Turn.web_answer, Turn.web_sources).where(
            Turn.chat_id == chat.id, Turn.context_version == chat.context_version, Turn.status == "completed"
        ).order_by(Turn.created_at, Turn.id))
        video_metadata = {
            key: value for key, value in (
                ("title", source.title),
                ("channel_name", source.channel_name),
                ("channel_description", source.channel_description),
                ("published_on", source.published_on.isoformat() if source.published_on else None),
            ) if value is not None
        }
        def build(history, *, web=False, segments=() if use_rag else evidence):
            return build_messages(
                segments, history, body.question, snapshot, video_metadata=video_metadata, allow_external_knowledge=web,
            )

        base_messages = build([])
        base_web_messages = build([], web=True) if body.allow_external_knowledge else None
        video_tokens = input_token_bound(base_messages) if evidence else 0
        web_tokens = input_token_bound(base_web_messages) if base_web_messages else 0
        estimated = max(video_tokens, web_tokens)
        history, web_history = [], []
        for question, prompt, answer, citations, web_answer, web_sources in prior.yield_per(20):
            if estimated > config.max_context_tokens:
                break
            item = {"question": question, "prompt": prompt}
            # Each turn can retrieve a different subset of the same transcript.
            answer = answer_without_citations(answer, citations)
            if evidence:
                # Older web turns can contain both types of material in the same answer.
                video_item = {**item, "answer": None if web_sources and web_answer is None else answer}
                video_tokens += len(json.dumps(video_item, ensure_ascii=False, separators=(",", ":")).encode()) + bool(history)
                history.append(video_item)
            if base_web_messages:
                web_item = {**item, "answer": answer, "web_answer": web_answer}
                web_tokens += len(json.dumps(web_item, ensure_ascii=False, separators=(",", ":")).encode()) + bool(web_history)
                web_history.append(web_item)
            estimated = max(video_tokens, web_tokens)
        if estimated > config.max_context_tokens:
            raise error(422, "context_too_large", estimated_tokens=estimated, max_tokens=config.max_context_tokens)
        messages = build(history) if history else base_messages
        web_messages = build(web_history, web=True) if web_history else base_web_messages

        key = provider_key()
        if not key:
            raise error(503, "generation_unavailable")
        statement = insert(Operation).values(
            account_id=account.id, id=body.operation_id, chat_id=chat.id, fingerprint=fingerprint
        ).on_conflict_do_nothing(index_elements=[Operation.account_id, Operation.id])
        if db.scalar(statement.returning(Operation.id)) is None:
            existing = db.get(Operation, (account.id, body.operation_id))
            return use_existing(db, existing, chat, fingerprint, response)

        # Serialize admission across the UTC date boundary as well as within a quota day.
        db.execute(text("SELECT pg_advisory_xact_lock(1498694472, 1)"))
        now = datetime.now(timezone.utc)
        reserve_quota(db, account.id, now.date())
        active = db.scalar(select(func.count()).select_from(Turn).where(
            Turn.status == "pending", Turn.expires_at > now,
        ))
        if active >= config.max_concurrent_generations:
            raise error(429, "generation_busy")
        turn = Turn(
            chat_id=chat.id, operation_id=body.operation_id, source_id=source.id,
            context_version=chat.context_version, range_start=chat.range_start, range_end=chat.range_end,
            question=body.question, prompt_snapshot=snapshot, created_at=now, expires_at=now + timedelta(seconds=90),
        )
        chat.updated_at = now
        db.add(turn)

    rag_search = None
    try:
        if use_rag:
            query = rewrite_rag_query(
                key, body.question, snapshot["instructions"] if snapshot else None,
                language=source.language, history=web_history if web_messages is not None else history,
            )
            ranked = retrieve(config, source, evidence, turn.range_start, turn.range_end, query)
            rag_search = {"query": query, "subtitle_ids": []}
            evidence, messages, web_messages = fit_rag_context(
                ranked, build, history, web_history, web_messages is not None, config.max_context_tokens,
            )
            rag_search["subtitle_ids"] = [segment["id"] for segment in evidence]
        if use_rag and not evidence and web_messages is None:
            reply = GeneratedTurn(ModelReply(
                answer="No se encontraron subtítulos relevantes en el tramo seleccionado.",
                citations=[], insufficient_evidence=True,
            ))
        else:
            reply = generate(messages, key, evidence=evidence, web_messages=web_messages)
        video = reply.video
        citations = verified_citations(video, evidence) if video else []
        if use_rag:
            # Keep restored excerpts within the exact evidence that supported the answer.
            citations = [{**citation, "excerpt": citation["text"]} for citation in citations]
        outcome = {
            "status": "completed",
            "answer": video.answer if video else None,
            "citations": citations,
            "web_answer": reply.web_answer, "web_sources": reply.web_sources,
            "insufficient_evidence": video.insufficient_evidence if video else not evidence,
        }
    except ModelFailure as failure:
        outcome = {"status": "failed", "error": str(failure)}

    if rag_search is not None:
        outcome["rag_search"] = rag_search
    with db_session() as db, db.begin():
        db.execute(update(Turn).where(Turn.id == turn.id, Turn.status == "pending").values(**outcome))
        saved = find_turn(db, chat_id, body.operation_id)
        return show_turn(saved, source)
