import asyncio
import json
import os
import subprocess
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from unittest.mock import MagicMock
from uuid import uuid4

import httpx
import pytest
from alembic import command
from alembic.config import Config
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from app import generation, main, transcripts
from app.config import Settings, settings
from app.db import engine
from app.errors import error
from app.generation import ModelFailure, ModelReply, verified_citations
from app.lambda_handler import handler
from app.main import app
from app.models import Account
from app.routes import auth, chats, turns
from app.transcripts import normalize, subtitle_tracks, video_id

ORIGIN = "http://localhost:5173"
VIDEO = "abcdefghijk"
CHANNEL_ID = "UC" + "a" * 22
CHANNEL_CONTEXT = {"channel_name": "Canal de prueba", "channel_description": "Divulgación científica"}
VIDEO_DESCRIPTION = "Descripción del vídeo\nUna segunda línea."
SOURCE = {
    "video_id": VIDEO, "title": "Vídeo de prueba", "duration": 20, "language": "es",
    "kind": "manual", "version": "a" * 64, "video_description": VIDEO_DESCRIPTION,
    **CHANNEL_CONTEXT,
    "segments": [
        {"id": 1, "start": 0, "end": 5, "text": "Contenido permitido"},
        {"id": 2, "start": 4, "end": 8, "text": "Solapa el límite"},
        {"id": 3, "start": 10, "end": 15, "text": "Fuera del rango"},
    ],
}


def test_transcript_input_and_normalization():
    assert video_id(f"https://youtu.be/{VIDEO}") == VIDEO
    for invalid in (f"https://youtu.be/{VIDEO}?list=123", f"https://youtube.com.example.org/watch?v={VIDEO}"):
        with pytest.raises(HTTPException) as failure:
            video_id(invalid)
        assert failure.value.detail["code"] == "invalid_video_url"
    track_url = "https://www.youtube.com/api/timedtext?lang=es"
    metadata = {"subtitles": {"es": [{"ext": "json3", "url": track_url}]}}
    assert subtitle_tracks(metadata)[("es", "manual")]["url"] == track_url
    event = {"tStartMs": 1000, "dDurationMs": 500, "segs": [{"utf8": " hola\n mundo "}]}
    assert normalize({"events": [event, event]}, 2) == [{"id": 1, "start": 1, "end": 1.5, "text": "hola mundo"}]


def test_subtitle_priority_and_automatic_aliases():
    def track(language, suffix=""):
        return [{"ext": "json3", "url": f"https://www.youtube.com/api/timedtext?lang={language}{suffix}"}]

    metadata = {
        "subtitles": {"en-eEY6OEpapPo": track("en"), "pt-BR": track("pt-BR"), "ja": track("ja")},
        "automatic_captions": {
            "ja": track("ja", "&kind=asr"), "ja-orig": track("ja", "&kind=asr"),
            "en": track("ja", "&tlang=en"), "ru": track("ru", "&kind=asr"),
        },
    }
    assert list(subtitle_tracks(metadata)) == [
        ("ja", "manual"), ("en-eEY6OEpapPo", "manual"), ("ja", "automatic"), ("pt-BR", "manual"), ("ru", "automatic"),
    ]
    metadata["formats"] = [{"language": "pt", "language_preference": 10}]
    assert next(iter(subtitle_tracks(metadata))) == ("pt-BR", "manual")
    del metadata["subtitles"]["pt-BR"]
    assert next(iter(subtitle_tracks(metadata))) == ("en-eEY6OEpapPo", "manual")
    del metadata["subtitles"]["en-eEY6OEpapPo"]
    metadata["automatic_captions"]["en"] = track("en", "&kind=asr")
    assert next(iter(subtitle_tracks(metadata))) == ("en", "automatic")
    assert list(subtitle_tracks({"subtitles": {"ru": track("ru")}})) == [("ru", "manual")]


def test_model_citations_must_match_evidence():
    with pytest.raises(ModelFailure):
        verified_citations(ModelReply(answer="Respuesta [2]", citations=[2], insufficient_evidence=False), SOURCE["segments"][:1])


@pytest.mark.parametrize(("answer", "citations"), [
    ("Respuesta", [1]),
    ("Respuesta [1]", [1, 2]),
    ("Respuesta [1, 2]", [1]),
    ("Respuesta [1,2]", [1, 2]),
    ("Respuesta [ 1 ]", [1]),
    ("Respuesta [01]", [1]),
])
def test_model_citations_must_use_the_inline_format(answer, citations):
    reply = ModelReply(answer=answer, citations=citations, insufficient_evidence=False)
    with pytest.raises(ModelFailure, match="invalid_model_citations"):
        verified_citations(reply, SOURCE["segments"])


def test_model_citations_accept_grouped_and_repeated_ids():
    reply = ModelReply(answer="Respuesta [1, 2]. Otra afirmación [1].", citations=[1, 2], insufficient_evidence=False)
    assert verified_citations(reply, SOURCE["segments"]) == SOURCE["segments"][:2]


def test_model_citations_accept_insufficient_evidence_without_citations():
    reply = ModelReply(answer="El tramo no menciona ese tema.", citations=[], insufficient_evidence=True)
    assert verified_citations(reply, SOURCE["segments"]) == []


@pytest.mark.parametrize("channel_available", [True, False])
def test_transcript_import_keeps_channel_name_even_if_description_fails(monkeypatch, channel_available):
    def metadata(url, timeout, *options):
        if url.endswith("/about"):
            assert url == f"https://www.youtube.com/channel/{CHANNEL_ID}/about"
            assert 0 < timeout <= 3
            if not channel_available:
                raise subprocess.TimeoutExpired("yt-dlp", timeout)
            return {"channel_id": CHANNEL_ID, "description": CHANNEL_CONTEXT["channel_description"]}
        assert "title,description,channel" in options[-1]
        return {"formats": [], "video": {
            "id": VIDEO, "title": SOURCE["title"], "duration": 20, "channel_id": CHANNEL_ID,
            "channel": CHANNEL_CONTEXT["channel_name"], "description": f"\n{VIDEO_DESCRIPTION}\x00\n",
            "subtitles": {"es": [{"ext": "json3", "url": "https://www.youtube.com/api/timedtext?lang=es"}]},
        }}

    async def download(*_):
        return json.dumps({"events": [{"tStartMs": 0, "dDurationMs": 1000, "segs": [{"utf8": "Hola"}]}]})

    monkeypatch.setattr(transcripts, "settings", lambda: Settings(_env_file=None))
    monkeypatch.setattr(transcripts, "yt_dlp_metadata", metadata)
    monkeypatch.setattr(transcripts, "download_track", download)
    source = transcripts.load_transcript(VIDEO)
    assert source["channel_name"] == CHANNEL_CONTEXT["channel_name"]
    assert source["video_description"] == VIDEO_DESCRIPTION
    expected = CHANNEL_CONTEXT["channel_description"] if channel_available else None
    assert source.get("channel_description") == expected


def test_generation_instructions_respect_the_selected_knowledge_mode():
    evidence = SOURCE["segments"][:1]
    history = [{"answer": "Conocimiento externo de una respuesta anterior"}]
    metadata = {"title": SOURCE["title"]}
    video_only = generation.build_messages(evidence, history, "Pregunta", None, video_metadata=metadata)
    external = generation.build_messages(
        evidence, history, "Pregunta", None, video_metadata=metadata, allow_external_knowledge=True,
    )
    assert video_only[1] == external[1]
    assert json.loads(video_only[1]["content"])["video_metadata"] == metadata
    assert "exclusivamente los segmentos de evidencia" in video_only[0]["content"]
    assert "Usa el historial solo para interpretar seguimientos" in video_only[0]["content"]
    assert "«Conocimiento externo»" in external[0]["content"]
    assert all("answer en Markdown" in messages[0]["content"] for messages in (video_only, external))


@pytest.mark.parametrize("provider", ["", "google-ai-studio"])
def test_generation_provider_routing(monkeypatch, provider):
    config = Settings(_env_file=None, openrouter_provider=provider)
    monkeypatch.setattr(generation, "settings", lambda: config)
    reply = ModelReply(answer="Respuesta", citations=[1], insufficient_evidence=False)

    def complete(request):
        payload = json.loads(request.content)
        assert payload["provider"] == {
            "require_parameters": True, "allow_fallbacks": not provider, "data_collection": "deny",
            **({"only": [provider]} if provider else {}),
        }
        return httpx.Response(200, json={"choices": [{
            "finish_reason": "stop", "message": {"content": reply.model_dump_json()},
        }]})

    client = httpx.AsyncClient(transport=httpx.MockTransport(complete))
    monkeypatch.setattr(generation.httpx, "AsyncClient", lambda: client)
    assert generation.generate([], "test-key") == reply


def test_health_via_http_and_mangum():
    client = TestClient(app)
    assert client.get("/api/health").json() == {"status": "ok"}
    assert client.post("/api/auth/google/challenge").status_code == 403
    assert client.post("/api/auth/google", headers={"Origin": ORIGIN}, content=b"x" * 100_000).status_code == 413
    event = {
        "version": "2.0", "rawPath": "/api/health", "rawQueryString": "",
        "headers": {"host": "example.com"},
        "requestContext": {"http": {"method": "GET", "path": "/api/health", "sourceIp": "127.0.0.1"}},
        "isBase64Encoded": False,
    }
    loop = asyncio.new_event_loop()
    try:
        asyncio.set_event_loop(loop)
        result = handler(event, None)
    finally:
        asyncio.set_event_loop(None)
        loop.close()
    assert result["statusCode"] == 200
    assert result["headers"]["cache-control"] == "no-store"


@pytest.fixture
def postgres():
    test_url = os.getenv("YTCHAT_TEST_DATABASE_URL")
    if not test_url:
        pytest.skip("Set YTCHAT_TEST_DATABASE_URL to a dedicated PostgreSQL test database")
    admin = create_engine(test_url)
    schema = "ytchat_test_" + uuid4().hex
    with admin.begin() as connection:
        connection.execute(text(f"CREATE SCHEMA {schema}"))
    test_db = make_url(test_url).update_query_dict({"options": f"-c search_path={schema}"})
    with pytest.MonkeyPatch.context() as patch:
        for key, value in {
            "DATABASE_URL": test_db.render_as_string(hide_password=False), "GOOGLE_CLIENT_ID": "test-client",
            "WEB_ORIGIN": ORIGIN, "OPENROUTER_API_KEY": "test-key", "OPENROUTER_MODEL": "test/model",
            "MODEL_CONTEXT_WINDOW": "153500", "MAX_CONTEXT_TOKENS": "150000", "MAX_OUTPUT_TOKENS": "3500",
            "DAILY_USER_REQUESTS": "2", "DAILY_GLOBAL_REQUESTS": "2",
        }.items():
            patch.setenv(key, value)
        for key in ("DB_SECRET_ARN", "OPENROUTER_SECRET_ARN"):
            patch.setenv(key, "")
        for key in ("GOOGLE_ALLOWED_SUBJECTS", "GOOGLE_ALLOWED_EMAILS"):
            patch.setenv(key, "[]")
        settings.cache_clear()
        engine.cache_clear()
        config = Config("alembic.ini")
        try:
            command.upgrade(config, "head")
            command.check(config)
            yield
        finally:
            settings.cache_clear()
            engine.cache_clear()
            with admin.begin() as connection:
                connection.execute(text(f"DROP SCHEMA {schema} CASCADE"))
            admin.dispose()


def login_client(monkeypatch, subject):
    client = TestClient(app, headers={"Origin": ORIGIN})
    challenge = client.post("/api/auth/google/challenge")
    assert challenge.status_code == 200
    assert challenge.json()["client_id"] == "test-client"
    nonce = challenge.json()["nonce"]
    old_attempt = client.cookies.get(auth.ATTEMPT_COOKIE)
    monkeypatch.setattr(auth, "verify_google", lambda *_: {"sub": subject, "nonce": nonce, "name": "Nombre"})
    result = client.post("/api/auth/google", json={"credential": "fake-token"})
    assert result.status_code == 200, result.text
    assert "HttpOnly" in result.headers["set-cookie"]
    client.cookies.set(auth.ATTEMPT_COOKIE, old_attempt, path=auth.ATTEMPT_PATH)
    assert client.post("/api/auth/google", json={"credential": "fake-token"}).status_code == 401
    return client


@pytest.mark.parametrize(("claims", "allowed_subjects", "expected"), [
    ({"sub": "email-account", "email": "Allowed@Gmail.com", "email_verified": True}, [], 200),
    ({"sub": "email-account", "email": "allowed@gmail.com", "email_verified": False}, [], 403),
    ({"sub": "email-account", "email": "allowed@gmail.com"}, [], 403),
    ({"sub": "email-account", "email": "other@gmail.com", "email_verified": True}, [], 403),
    ({"sub": "legacy-account"}, ["legacy-account"], 200),
])
def test_google_login_allowlist(monkeypatch, claims, allowed_subjects, expected):
    config = Settings(
        _env_file=None, google_client_id="test-client", web_origin=ORIGIN,
        google_allowed_emails=[" Allowed@Gmail.com "], google_allowed_subjects=allowed_subjects,
    )
    monkeypatch.setattr(main, "settings", lambda: config)
    monkeypatch.setattr(auth, "settings", lambda: config)
    monkeypatch.setattr(auth, "verify_google", lambda *_: {"nonce": "test-nonce", **claims})
    session = MagicMock()
    session.__enter__.return_value = session
    account = Account(id=uuid4(), google_sub=claims["sub"], display_name=None)
    session.scalar.side_effect = ["consumed-attempt", account]
    db_session = MagicMock(return_value=session)
    monkeypatch.setattr(auth, "db_session", db_session)

    client = TestClient(app, headers={"Origin": ORIGIN})
    client.cookies.set(auth.ATTEMPT_COOKIE, "test-attempt", path=auth.ATTEMPT_PATH)
    response = client.post("/api/auth/google", json={"credential": "fake-token"})

    assert response.status_code == expected
    if expected == 200:
        assert response.json()["id"] == str(account.id)
        assert client.cookies.get(auth.SESSION_COOKIE)
    else:
        assert response.json()["detail"]["code"] == "account_not_allowed"
        db_session.assert_not_called()


def test_persisted_flow_and_concurrent_quota(postgres, monkeypatch):
    monkeypatch.setattr(chats, "load_transcript", lambda _: SOURCE)
    first = login_client(monkeypatch, "first-" + uuid4().hex)
    second = login_client(monkeypatch, "second-" + uuid4().hex)
    assert first.get("/api/auth/me").json()["id"] != second.get("/api/auth/me").json()["id"]
    assert first.get("/api/ready").status_code == 200

    def create(client):
        result = client.post("/api/chats", json={"url": f"https://youtu.be/{VIDEO}"})
        assert result.status_code == 201, result.text
        chat = result.json()
        assert chat["channel_name"] == CHANNEL_CONTEXT["channel_name"]
        assert chat["video_description"] == VIDEO_DESCRIPTION
        return chat["id"]

    chat = create(first)
    second_chat = create(second)
    base = f"/api/chats/{chat}"
    assert second.get(base).status_code == 404
    assert second.get(f"{base}/transcript").status_code == 404
    tags = first.put(f"{base}/tags", json={"tags": ["Ciencia", "Inglés", "ciencia"]}).json()["tags"]
    assert len(tags) == 2
    items = first.get("/api/chats", params={"tag_id": tags[0]["id"]}).json()["items"]
    assert len(items) == 1
    assert items[0]["video_description"] == VIDEO_DESCRIPTION

    range_response = first.patch(f"{base}/range", json={"start": 0, "end": 5})
    version = range_response.json()["context_version"]
    assert len(first.get(f"{base}/transcript").json()["segments"]) == 3
    assert "00:00:00.000" in first.get(f"{base}/transcript?download=true").text
    prompt = first.post("/api/prompts", json={"title": "Resumen", "instructions": "Resume el tramo"}).json()
    assert second.get(f"/api/prompts/{prompt['id']}").status_code == 404
    assert len(first.get("/api/prompts?q=umen").json()["items"]) == 1

    entered, release = Event(), Event()
    calls = []

    def fake_generator(messages, _key):
        calls.append(messages)
        if len(calls) == 1:
            entered.set()
            assert release.wait(5)
        return ModelReply(answer="Respuesta [1]", citations=[1], insufficient_evidence=False)

    monkeypatch.setattr(turns, "generate", fake_generator)
    body = {"operation_id": str(uuid4()), "prompt_id": prompt["id"], "context_version": version}
    try:
        with ThreadPoolExecutor(2) as workers:
            first_job = workers.submit(first.post, f"{base}/turns", json=body)
            try:
                assert entered.wait(5)
                assert first.get(f"{base}/operations/{body['operation_id']}").status_code == 202
                pending_turn = first.get(f"{base}/turns").json()["items"][0]
                assert first.delete(f"{base}/turns/{pending_turn['id']}").status_code == 409
                assert first.post(f"{base}/turns", json=body).status_code == 202
                assert first.patch(f"{base}/range", json={"start": 0, "end": 15}).status_code == 409
            finally:
                release.set()
            result = first_job.result()
    finally:
        release.set()
    assert result.status_code == 201, result.text
    assert result.json()["citations"] == SOURCE["segments"][:1]
    assert json.loads(calls[0][1]["content"])["video_metadata"] == {"title": SOURCE["title"], **CHANNEL_CONTEXT}
    assert "Solapa el límite" not in calls[0][1]["content"]
    assert first.post(f"{base}/turns", json=body).status_code == 200
    assert first.post(f"{base}/turns", json={**body, "allow_external_knowledge": False}).status_code == 200
    assert first.post(f"{base}/turns", json={**body, "allow_external_knowledge": True}).status_code == 409
    assert first.post(f"{base}/turns", json={**body, "question": "Otro"}).status_code == 409

    def another_turn(client, chat_id, context_version):
        return client.post(f"/api/chats/{chat_id}/turns", json={
            "operation_id": str(uuid4()), "question": "Pregunta", "context_version": context_version,
        })

    with ThreadPoolExecutor(2) as workers:
        tasks = [workers.submit(another_turn, first, chat, version), workers.submit(another_turn, second, second_chat, 1)]
        assert sorted(task.result().status_code for task in tasks) == [201, 429]
    assert len(calls) == 2

    assert first.delete(f"/api/prompts/{prompt['id']}").status_code == 204
    assert first.get(f"{base}/operations/{body['operation_id']}").json()["prompt"]["title"] == "Resumen"
    before = first.get("/api/usage").json()
    assert first.delete(f"{base}/turns").status_code == 204
    assert first.post(f"{base}/turns", json=body).status_code == 410
    assert first.get("/api/usage").json() == before
    assert first.get(base).json()["range"] == {"start": 0, "end": 5}
    assert first.delete(base).status_code == 204
    old_session = first.cookies.get(auth.SESSION_COOKIE)
    assert first.post("/api/auth/logout").status_code == 204
    assert first.get("/api/auth/me", headers={"Cookie": f"{auth.SESSION_COOKIE}={old_session}"}).status_code == 401


def test_deleting_one_turn_preserves_the_other_turn_and_the_saved_prompt(postgres, monkeypatch):
    monkeypatch.setattr(chats, "load_transcript", lambda _: SOURCE)
    monkeypatch.setattr(turns, "generate", lambda *_: ModelReply(
        answer="Respuesta [1]", citations=[1], insufficient_evidence=False,
    ))
    client = login_client(monkeypatch, "owner")
    other = login_client(monkeypatch, "another-account")
    url = {"url": f"https://youtu.be/{VIDEO}"}
    chat = client.post("/api/chats", json=url).json()
    other_chat = other.post("/api/chats", json=url).json()
    prompt = client.post("/api/prompts", json={"title": "Resumen", "instructions": "Resume el tramo"}).json()
    path = f"/api/chats/{chat['id']}"
    version = chat["context_version"]
    body = {"context_version": version, "operation_id": str(uuid4()), "prompt_id": prompt["id"]}
    removed = client.post(f"{path}/turns", json=body).json()
    kept = client.post(f"{path}/turns", json={"context_version": version, "operation_id": str(uuid4()),
                                             "question": "Otra pregunta"}).json()
    target = f"{path}/turns/{removed['id']}"
    assert other.delete(target).status_code == 404
    assert other.delete(f"/api/chats/{other_chat['id']}/turns/{removed['id']}").status_code == 204
    assert client.get(f"{path}/turns").json()["items"] == [kept, removed]
    assert client.delete(target).status_code == 204
    assert client.delete(target).status_code == 204
    assert client.get(f"{path}/turns").json()["items"] == [kept]
    assert client.get(path).json()["context_version"] == version
    assert client.get(f"/api/prompts/{prompt['id']}").json() == prompt
    assert client.get(f"{path}/operations/{body['operation_id']}").status_code == 410
    assert client.post(f"{path}/turns", json=body).status_code == 410


def test_opening_saved_chat_recovers_missing_video_metadata(postgres, monkeypatch):
    legacy = {key: value for key, value in SOURCE.items() if key not in {"channel_name", "video_description"}}
    monkeypatch.setattr(chats, "load_transcript", lambda _: legacy)
    client = login_client(monkeypatch, "legacy-owner")
    other = login_client(monkeypatch, "other-account")
    original = client.post("/api/chats", json={"url": f"https://youtu.be/{VIDEO}"}).json()
    path = f"/api/chats/{original['id']}"
    assert original["video_description"] is None

    def metadata(identifier, _timeout):
        assert identifier == VIDEO
        return {"description": f"\n{VIDEO_DESCRIPTION}\n", "uploader": CHANNEL_CONTEXT["channel_name"]}

    monkeypatch.setattr(transcripts, "video_metadata", metadata)
    params = {"include_video_metadata": "true"}
    assert other.get(f"{path}/subtitles", params=params).status_code == 404
    assert client.get(f"{path}/subtitles").json() == []
    assert client.get(path).json()["video_description"] is None

    response = client.get(f"{path}/subtitles", params=params)
    assert response.json() == {"tracks": [], "video_description": VIDEO_DESCRIPTION,
                               "channel_name": CHANNEL_CONTEXT["channel_name"]}
    assert client.get("/api/chats").json()["items"] == [{
        **original, "video_description": VIDEO_DESCRIPTION, "channel_name": CHANNEL_CONTEXT["channel_name"],
    }]
    assert client.get(f"{path}/transcript").json()["segments"] == SOURCE["segments"]


def test_switching_subtitles_preserves_range_and_previous_turn_source(postgres, monkeypatch):
    selection = {"language": "ja", "kind": "automatic"}
    available = [
        {"language": "es", "kind": "manual", "locale": "es", "name": "Spanish"},
        {**selection, "locale": "ja", "name": "Japanese"},
    ]
    japanese = [{"id": 1, "start": 0, "end": 5, "text": "日本語の字幕"}]
    alternate = {**SOURCE, **selection, "version": "b" * 64, "segments": japanese}

    def load(identifier, requested=None):
        assert identifier == VIDEO
        if requested is None:
            return {**SOURCE, "subtitle_tracks": available}
        if requested == ("ja", "automatic"):
            return {**alternate, "subtitle_tracks": available}
        raise error(422, "subtitle_track_unavailable")

    monkeypatch.setattr(chats, "load_transcript", load)
    monkeypatch.setattr(chats, "list_subtitle_tracks", lambda _: available)
    monkeypatch.setattr(turns, "generate", lambda *_: ModelReply(
        answer="Respuesta [1]", citations=[1], insufficient_evidence=False,
    ))
    client = login_client(monkeypatch, "first")
    other = login_client(monkeypatch, "second")
    created = client.post("/api/chats", json={"url": f"https://youtu.be/{VIDEO}"}).json()
    assert created["subtitle_tracks"] == available
    path = f"/api/chats/{created['id']}"
    assert client.get(f"{path}/subtitles").json() == available
    assert other.get(f"{path}/subtitles").status_code == 404
    assert other.patch(f"{path}/subtitles", json=selection).status_code == 404
    assert other.post(f"{path}/subtitles/refresh").status_code == 404

    initial = client.patch(f"{path}/range", json={"start": 0, "end": 5}).json()
    first = {"operation_id": str(uuid4()), "question": "Pregunta", "context_version": initial["context_version"]}
    assert client.post(f"{path}/turns", json=first).json()["citations"] == SOURCE["segments"][:1]
    before_failure = client.get(path).json()
    assert client.patch(f"{path}/subtitles", json={**selection, "language": "ru"}).status_code == 422
    assert client.get(path).json() == before_failure

    response = client.patch(f"{path}/subtitles", json=selection)
    assert response.status_code == 200, response.text
    switched = response.json()
    assert switched["range"] == initial["range"]
    assert switched["language"] == "ja" and switched["subtitle_kind"] == "automatic"
    assert switched["context_version"] == initial["context_version"] + 1
    assert client.patch(f"{path}/subtitles", json=selection).json()["context_version"] == switched["context_version"]
    assert client.get(f"{path}/transcript").json()["segments"] == japanese
    assert client.get(path).json()["source_version"] == alternate["version"]

    next_turn = {**first, "operation_id": str(uuid4())}
    assert client.post(f"{path}/turns", json=next_turn).json()["detail"]["code"] == "context_changed"
    next_turn["context_version"] = switched["context_version"]
    assert client.post(f"{path}/turns", json=next_turn).json()["citations"] == japanese
    history = client.get(f"{path}/turns").json()["items"]
    assert [(item["language"], item["source_version"]) for item in history] == [
        ("ja", alternate["version"]), ("es", SOURCE["version"]),
    ]
    assert client.get(f"{path}/operations/{first['operation_id']}").json()["source_version"] == SOURCE["version"]
    assert client.post(f"{path}/turns", json=first).json()["source_version"] == SOURCE["version"]

    refresh_path = f"{path}/subtitles/refresh"
    same = client.post(refresh_path)
    assert same.status_code == 200, same.text
    assert same.json()["context_version"] == switched["context_version"]
    assert same.json()["subtitle_tracks"] == available

    updated_segments = [{**japanese[0], "text": "Actualizado en YouTube"}]
    alternate.update(version="c" * 64, segments=updated_segments)
    refreshed = client.post(refresh_path)
    assert refreshed.status_code == 200, refreshed.text
    assert refreshed.json()["language"] == "ja"
    assert refreshed.json()["range"] == initial["range"]
    assert refreshed.json()["context_version"] == switched["context_version"] + 1
    assert client.get(f"{path}/transcript").json()["segments"] == updated_segments
    assert client.get(f"{path}/turns").json()["items"] == history

    def unavailable(*_):
        raise error(422, "subtitle_track_unavailable")

    monkeypatch.setattr(chats, "load_transcript", unavailable)
    assert client.post(refresh_path).status_code == 422
    assert client.get(f"{path}/transcript").json()["segments"] == updated_segments
