import os
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from app.config import settings
from app.db import engine
from app.generation import ModelFailure, ModelReply, verified_citations
from app.lambda_handler import handler
from app.main import app
from app.routes import auth, chats, turns
from app.transcripts import choose_track, normalize, video_id

ORIGIN = "http://localhost:5173"
VIDEO = "abcdefghijk"
SOURCE = {
    "video_id": VIDEO, "title": "Vídeo de prueba", "duration": 20, "language": "es",
    "kind": "manual", "version": "a" * 64,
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
    assert choose_track(metadata, ("es",)) == ("es", "manual", track_url)
    event = {"tStartMs": 1000, "dDurationMs": 500, "segs": [{"utf8": " hola\n mundo "}]}
    assert normalize({"events": [event, event]}, 2) == [{"id": 1, "start": 1, "end": 1.5, "text": "hola mundo"}]


def test_model_citations_must_match_evidence():
    with pytest.raises(ModelFailure):
        verified_citations(ModelReply(answer="Respuesta", citations=[2], insufficient_evidence=False), SOURCE["segments"][:1])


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
    result = handler(event, None)
    assert result["statusCode"] == 200
    assert result["headers"]["cache-control"] == "no-store"


@pytest.fixture(scope="module")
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
            "MODEL_CONTEXT_WINDOW": "30000", "DAILY_USER_REQUESTS": "2", "DAILY_GLOBAL_REQUESTS": "2",
        }.items():
            patch.setenv(key, value)
        for key in ("DB_SECRET_ARN", "OPENROUTER_SECRET_ARN"):
            patch.setenv(key, "")
        patch.setenv("GOOGLE_ALLOWED_SUBJECTS", "[]")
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
    nonce = challenge.json()["nonce"]
    old_attempt = client.cookies.get(auth.ATTEMPT_COOKIE)
    monkeypatch.setattr(auth, "verify_google", lambda *_: {"sub": subject, "nonce": nonce, "name": "Nombre"})
    result = client.post("/api/auth/google", json={"credential": "fake-token"})
    assert result.status_code == 200, result.text
    assert "HttpOnly" in result.headers["set-cookie"]
    client.cookies.set(auth.ATTEMPT_COOKIE, old_attempt, path=auth.ATTEMPT_PATH)
    assert client.post("/api/auth/google", json={"credential": "fake-token"}).status_code == 401
    return client


def test_persisted_flow_and_concurrent_quota(postgres, monkeypatch):
    monkeypatch.setattr(chats, "load_transcript", lambda _: SOURCE)
    first = login_client(monkeypatch, "first-" + uuid4().hex)
    second = login_client(monkeypatch, "second-" + uuid4().hex)
    assert first.get("/api/auth/me").json()["id"] != second.get("/api/auth/me").json()["id"]
    assert first.get("/api/ready").status_code == 200

    def create(client):
        result = client.post("/api/chats", json={"url": f"https://youtu.be/{VIDEO}"})
        assert result.status_code == 201, result.text
        return result.json()["id"]

    chat = create(first)
    second_chat = create(second)
    base = f"/api/chats/{chat}"
    assert second.get(base).status_code == 404
    assert second.get(f"{base}/transcript").status_code == 404
    tags = first.put(f"{base}/tags", json={"tags": ["Ciencia", "Inglés", "ciencia"]}).json()["tags"]
    assert len(tags) == 2
    assert len(first.get("/api/chats", params={"tag_id": tags[0]["id"]}).json()["items"]) == 1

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
        return ModelReply(answer="Respuesta", citations=[1], insufficient_evidence=False)

    monkeypatch.setattr(turns, "generate", fake_generator)
    body = {"operation_id": str(uuid4()), "prompt_id": prompt["id"], "context_version": version}
    try:
        with ThreadPoolExecutor(2) as workers:
            first_job = workers.submit(first.post, f"{base}/turns", json=body)
            try:
                assert entered.wait(5)
                assert first.get(f"{base}/operations/{body['operation_id']}").status_code == 202
                assert first.post(f"{base}/turns", json=body).status_code == 202
                assert first.patch(f"{base}/range", json={"start": 0, "end": 15}).status_code == 409
            finally:
                release.set()
            result = first_job.result()
    finally:
        release.set()
    assert result.status_code == 201, result.text
    assert result.json()["citations"] == SOURCE["segments"][:1]
    assert "Solapa el límite" not in calls[0][1]["content"]
    assert first.post(f"{base}/turns", json=body).status_code == 200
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
