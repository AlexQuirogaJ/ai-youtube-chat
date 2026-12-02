import json
import os
import subprocess
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
from pathlib import Path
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

from app import generation, main, rag, transcripts
from app.citation_excerpts import citation_excerpt
from app.config import Settings, settings
from app.db import engine
from app.errors import error
from app.generation import GeneratedTurn, ModelFailure, ModelReply, verified_citations
from app.main import app
from app.models import Account
from app.routes import auth, chats, turns
from app.transcripts import normalize, subtitle_tracks, video_id

ORIGIN = "http://localhost:5173"
VIDEO = "abcdefghijk"
CHANNEL_ID = "UC" + "a" * 22
CHANNEL_CONTEXT = {"channel_name": "Canal de prueba", "channel_description": "Divulgación científica"}
VIDEO_DESCRIPTION = "Descripción del vídeo\nUna segunda línea."
PUBLISHED_ON = date(2024, 10, 8)
SOURCE = {
    "video_id": VIDEO, "title": "Vídeo de prueba", "duration": 20, "language": "es",
    "kind": "manual", "version": "a" * 64, "video_description": VIDEO_DESCRIPTION, "published_on": PUBLISHED_ON,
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


@pytest.mark.parametrize(("texts", "index", "language", "expected"), [
    (["Primero. Después, el valor", "subió a 3.5", "puntos: otro dato."], 1, "es", "el valor subió a 3.5 puntos:"),
    (["Introducción:", "Una frase completa.", "Es otra frase."], 1, "es", "Una frase completa."),
    (["sin signos", "texto citado", "sigue sin signos"], 1, "es", "texto citado"),
    (["Empieza la", "frase. Luego sigue"], 0, "es", "Empieza la frase."),
    (["Antes. Termina", "aquí"], 1, "es", "Termina aquí"),
    (["Empieza aquí", ", luego continúa."], 0, "es", "Empieza aquí,"),
    (["前の文。これは", "字幕の", "例です。次の文"], 1, "ja", "これは字幕の例です。"),
])
def test_citation_excerpt(texts, index, language, expected):
    segments = [{"id": identifier, "text": text} for identifier, text in enumerate(texts, 1)]
    assert citation_excerpt(segments[index], segments, language) == expected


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


def test_rag_query_rewrite_falls_back_to_the_original_input(monkeypatch):
    monkeypatch.setattr(generation, "settings", lambda: Settings(_env_file=None))

    async def invalid_completion(*_):
        return {"content": '{"query": "  "}'}

    monkeypatch.setattr(generation, "request_completion", invalid_completion)
    assert generation.rewrite_rag_query(
        "test-key", "Pregunta original", "Instrucciones guardadas", language="es", history=[],
    ) == "Pregunta original\nInstrucciones guardadas"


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


def test_prior_answer_removes_saved_references_and_preserves_equations():
    answer = "Primera afirmación [1, 2]. Fórmula $x[1]$ [1]. Otro texto [99]."
    assert generation.answer_without_citations(answer, SOURCE["segments"][:2]) == (
        "Primera afirmación. Fórmula $x[1]$. Otro texto [99]."
    )


def test_latex_brackets_are_preserved_and_do_not_count_as_citations():
    answer = "Cuesta $5 o $10. El vídeo define $x[99]$ y $$y[98]$$ [1,2].\n\n" + r"""$$
\begin{aligned}
x[0] &= x[01] \\
     &= \frac{2}{3}
\end{aligned}
$$"""
    content = ModelReply(answer=answer, citations=[99], insufficient_evidence=False).model_dump_json()

    reply = generation.parse_video_reply({"content": content}, SOURCE["segments"])

    assert reply.answer == answer.replace("[1,2]", "[1, 2]")
    assert reply.citations == [1, 2]
    assert verified_citations(reply, SOURCE["segments"]) == SOURCE["segments"][:2]


def test_model_citations_accept_insufficient_evidence_without_citations():
    reply = ModelReply(answer="El tramo no menciona ese tema.", citations=[], insufficient_evidence=True)
    assert verified_citations(reply, SOURCE["segments"]) == []


def test_partial_video_answer_keeps_citations_separate_from_general_context():
    answer = (
        "La agrupación por continente es una clasificación propia.\n\n"
        "**Europa.** Recomiendan una novela de una autora francesa [1]."
    )
    content = ModelReply(answer=answer, citations=[1], insufficient_evidence=True).model_dump_json()
    reply = generation.parse_video_reply({"content": content}, SOURCE["segments"][:1])
    assert reply.answer == answer
    assert reply.insufficient_evidence
    assert reply.citations == [1]


@pytest.mark.parametrize("channel_available", [True, False])
def test_transcript_import_keeps_channel_name_even_if_description_fails(monkeypatch, tmp_path, channel_available):
    def metadata(url, timeout, *options):
        assert "--cookies" not in options
        if url.endswith("/about"):
            assert url == f"https://www.youtube.com/channel/{CHANNEL_ID}/about"
            assert 0 < timeout <= 3
            if not channel_available:
                raise subprocess.TimeoutExpired("yt-dlp", timeout)
            return {"channel_id": CHANNEL_ID, "description": CHANNEL_CONTEXT["channel_description"]}
        assert "title,description,channel" in options[-1]
        assert "upload_date" in options[-1]
        return {"formats": [], "video": {
            "id": VIDEO, "title": SOURCE["title"], "duration": 20, "channel_id": CHANNEL_ID,
            "upload_date": "20241008",
            "channel": CHANNEL_CONTEXT["channel_name"], "description": f"\n{VIDEO_DESCRIPTION}\x00\n",
            "subtitles": {"es": [{"ext": "json3", "url": "https://www.youtube.com/api/timedtext?lang=es"}]},
        }}

    async def download(*_):
        return json.dumps({"events": [{"tStartMs": 0, "dDurationMs": 1000, "segs": [{"utf8": "Hola"}]}]})

    monkeypatch.setattr(transcripts, "settings", lambda: Settings(
        _env_file=None, youtube_cookies_file=tmp_path / "missing.cookies.txt",
    ))
    monkeypatch.setattr(transcripts, "yt_dlp_metadata", metadata)
    monkeypatch.setattr(transcripts, "download_track", download)
    source = transcripts.load_transcript(VIDEO)
    assert source["channel_name"] == CHANNEL_CONTEXT["channel_name"]
    assert source["video_description"] == VIDEO_DESCRIPTION
    assert source["published_on"] == PUBLISHED_ON
    expected = CHANNEL_CONTEXT["channel_description"] if channel_available else None
    assert source.get("channel_description") == expected


@pytest.mark.parametrize(("availability", "oversized", "error_code"), [
    ("public", False, None),
    ("public", True, "transcript_too_large"),
    ("private", False, "video_unavailable"),
])
def test_authenticated_subtitles_use_a_temporary_cookie_copy(monkeypatch, tmp_path, availability, oversized, error_code):
    original = tmp_path / "youtube.cookies.txt"
    original.write_text("# Netscape HTTP Cookie File\n")
    config = Settings(_env_file=None, youtube_cookies_file=original, max_subtitle_bytes=256)
    temporary_files = []

    def run(timeout, *options, file_limit=None):
        cookies = Path(options[options.index("--cookies") + 1])
        if "--print" in options:
            assert cookies != original
            assert cookies.read_text() == original.read_text()
            temporary_files.append(cookies)
            cookies.write_text("# Netscape HTTP Cookie File\n# Updated by the extractor\n")
            return json.dumps({"formats": [], "video": {
                "id": VIDEO, "duration": 20, "availability": availability,
                "automatic_captions": {
                    "es": [{"ext": "json3", "url": "https://www.youtube.com/api/timedtext?lang=es"}],
                    "es-orig": [{"ext": "json3", "url": "https://www.youtube.com/api/timedtext?lang=es"}],
                },
            }}).encode()
        assert availability == "public"
        assert cookies == temporary_files[0]
        assert "Updated by the extractor" in cookies.read_text()
        assert "--write-auto-subs" in options and "--write-subs" not in options
        assert options[options.index("--sub-langs") + 1] == r"^es\-orig$"
        assert file_limit == config.max_subtitle_bytes + 1
        subtitle = cookies.with_name("subtitle.es-orig.json3")
        if oversized:
            subtitle.write_bytes(b"x" * file_limit)
            raise subprocess.CalledProcessError(1, "yt-dlp", stderr=b"File too large")
        subtitle.write_text(json.dumps({
            "events": [{"tStartMs": 0, "dDurationMs": 1000, "segs": [{"utf8": "Hola"}]}],
        }))
        return b""

    monkeypatch.setattr(transcripts, "settings", lambda: config)
    monkeypatch.setattr(transcripts, "run_yt_dlp", run)
    if error_code:
        with pytest.raises(HTTPException) as failure:
            transcripts.load_transcript(VIDEO)
        assert failure.value.detail["code"] == error_code
    else:
        source = transcripts.load_transcript(VIDEO)
        assert (source["language"], source["kind"]) == ("es", "automatic")
        assert [segment["text"] for segment in source["segments"]] == ["Hola"]
        assert transcripts.list_subtitle_tracks(VIDEO) == source["subtitle_tracks"]
    assert all(not path.exists() for path in temporary_files)
    assert original.read_text() == "# Netscape HTTP Cookie File\n"


def test_generation_instructions_respect_the_selected_knowledge_mode():
    evidence = SOURCE["segments"][:1]
    history = [{"answer": "Conocimiento externo de una respuesta anterior"}]
    metadata = {"title": SOURCE["title"]}
    video_only = generation.build_messages(evidence, history, "Pregunta", None, video_metadata=metadata)
    external = generation.build_messages(
        evidence, history, "Pregunta", None, video_metadata=metadata, allow_external_knowledge=True,
    )
    video_payload, web_payload = [json.loads(messages[1]["content"]) for messages in (video_only, external)]
    assert video_payload["evidence"] == [{"id": 1, "text": evidence[0]["text"]}]
    assert "evidence" not in web_payload
    assert web_payload["video_excerpt"] == evidence[0]["text"]
    assert json.loads(video_only[1]["content"])["video_metadata"] == metadata
    assert "Atribuye al vídeo únicamente afirmaciones sustentadas" in video_only[0]["content"]
    assert "empieza answer con un aviso breve" in video_only[0]["content"]
    assert "Usa el historial solo para interpretar seguimientos" in video_only[0]["content"]
    assert "contexto externo verificable" in external[0]["content"]
    assert "answer en Markdown" in video_only[0]["content"]
    example = video_only[0]["content"].split("Ejemplo de una cadena JSON con un bloque de varias líneas: ", 1)[1]
    latex, _ = json.JSONDecoder().raw_decode(example)
    assert latex.startswith("$$\n" + r"\begin{aligned}" + "\n")
    assert r"\frac{a+b}{c}" in latex
    assert r"\\" + "\n" in latex
    assert latex.endswith("\n" + r"\end{aligned}" + "\n$$")
    for messages in (video_only, external):
        assert generation.FOLLOW_UP_SCOPE in messages[0]["content"]
        assert "en LaTeX entre delimitadores $, por ejemplo $S_n$" in messages[0]["content"]
        assert "entre delimitadores $$, cada uno en su propia línea" in messages[0]["content"]
        assert "igualdades, sustituciones y transformaciones necesarias hasta llegar al resultado" in messages[0]["content"]


@pytest.mark.parametrize("today", [(2026, 12, 31), (2027, 1, 1)])
def test_temporal_web_queries_use_the_current_date(monkeypatch, today):
    class FixedClock(datetime):
        @classmethod
        def now(cls, tz):
            assert tz is timezone.utc
            return cls(*today, tzinfo=tz)

    monkeypatch.setattr(generation, "datetime", FixedClock)
    metadata = {"published_on": PUBLISHED_ON.isoformat()}
    messages = generation.build_messages(
        [], [], "¿Qué pasó este año?", None, video_metadata=metadata, allow_external_knowledge=True,
    )

    assert messages[0]["content"].startswith(f"Fecha actual de la conversación en UTC: {date(*today).isoformat()}.")
    assert "incluye su año" in messages[0]["content"]
    assert "Comprueba que los resultados describen hechos del periodo solicitado" in messages[0]["content"]
    payload = json.loads(messages[1]["content"])
    assert payload["video_metadata"] == metadata
    assert payload["question_with_dates"] == f"¿Qué pasó {today[0]}?"
    last_month = generation.build_messages(
        [], [], None, {"instructions": "What happened last month?"}, video_metadata=metadata,
        allow_external_knowledge=True,
    )
    expected = "2026-11" if today[1] == 12 else "2026-12"
    assert json.loads(last_month[1]["content"])["question_with_dates"] == f"What happened {expected}?"


@pytest.mark.parametrize("provider", ["", "google-ai-studio"])
@pytest.mark.parametrize("allow_external_knowledge", [False, True])
def test_generation_provider_routing(monkeypatch, provider, allow_external_knowledge):
    monkeypatch.setenv("OPENROUTER_PARALLEL_MODE", "fast")
    config = Settings(_env_file=None, openrouter_provider=provider)
    monkeypatch.setattr(generation, "settings", lambda: config)
    reply = ModelReply(answer="Respuesta [1]", citations=[1], insufficient_evidence=False)
    calls = []

    def complete(request):
        payload = json.loads(request.content)
        calls.append(payload)
        assert payload["provider"] == {
            "require_parameters": True, "allow_fallbacks": not provider, "data_collection": "deny",
            **({"only": [provider]} if provider else {}),
        }
        if "tools" in payload:
            assert payload["messages"] == [{"role": "user", "content": "web request"}]
            assert "response_format" not in payload
            assert payload["tools"][0]["type"] == "openrouter:web_search"
            assert payload["tools"][0]["parameters"]["engine"] == "parallel"
            assert payload["tools"][0]["parameters"]["mode"] == "fast"
            assert payload["tool_choice"] == "required"
            assert payload["max_tool_calls"] == payload["tools"][0]["parameters"]["max_uses"] == 1
            message = {
                "content": "Resultado externo [1] [parallel-0].",
                "annotations": [
                    {"type": "url_citation", "url_citation": {"url": url, "title": title}}
                    for url, title in [
                        ("https://example.org/reference", "Referencia"),
                        ("https://example.org/reference", "Duplicado"),
                        ("javascript:alert(1)", "Enlace inválido"),
                    ]
                ],
            }
        else:
            assert payload["messages"] == [{"role": "user", "content": "video request"}]
            assert "tool_choice" not in payload
            assert payload["response_format"]["type"] == "json_schema"
            message = {"content": reply.model_dump_json()}
        return httpx.Response(200, json={"choices": [{"finish_reason": "stop", "message": message}]})

    client = httpx.AsyncClient(transport=httpx.MockTransport(complete))
    monkeypatch.setattr(generation.httpx, "AsyncClient", lambda: client)
    result = generation.generate(
        [{"role": "user", "content": "video request"}], "test-key", evidence=SOURCE["segments"][:1],
        web_messages=[{"role": "user", "content": "web request"}] if allow_external_knowledge else None,
    )
    assert len(calls) == (2 if allow_external_knowledge else 1)
    assert result.video == reply
    assert result.web_answer == ("Resultado externo [1]." if allow_external_knowledge else None)
    expected = [{"url": "https://example.org/reference", "title": "Referencia"}] if allow_external_knowledge else []
    assert result.web_sources == expected


@pytest.mark.parametrize("first_reply", ["plain", "wrong_ids", "fenced_json"])
def test_video_reply_recovers_format_and_invalid_citations(monkeypatch, first_reply):
    monkeypatch.setattr(generation, "settings", lambda: Settings(_env_file=None))
    expected = ModelReply(answer="Respuesta [1, 2]", citations=[1, 2], insufficient_evidence=False)
    provider_reply = expected.model_copy(update={"answer": "Respuesta [1,2]", "citations": [3]})
    choices = {
        "plain": "Respuesta [1]",
        "wrong_ids": expected.model_copy(update={"answer": "Respuesta [99]"}).model_dump_json(),
        "fenced_json": f"```json\n{provider_reply.model_dump_json()}\n```",
    }
    requests = []

    def complete(request):
        payload = json.loads(request.content)
        requests.append(payload)
        assert "tools" not in payload
        content = choices[first_reply] if len(requests) == 1 else provider_reply.model_dump_json()
        return httpx.Response(200, json={"choices": [{"finish_reason": "stop", "message": {"content": content}}]})

    client = httpx.AsyncClient(transport=httpx.MockTransport(complete))
    monkeypatch.setattr(generation.httpx, "AsyncClient", lambda: client)
    result = generation.generate(
        [{"role": "system", "content": "Usa solo el vídeo"}], "test-key", evidence=SOURCE["segments"][:2],
    )

    assert len(requests) == (1 if first_reply == "fenced_json" else 2)
    if first_reply == "wrong_ids":
        assert "entre ellos 99" in requests[1]["messages"][0]["content"]
    assert result.video == expected
    assert verified_citations(result.video, SOURCE["segments"]) == SOURCE["segments"][:2]


def test_video_reply_rejects_an_invalid_citation_after_retry(monkeypatch, caplog):
    calls = []

    async def complete(_client, _key, _timeout, payload):
        calls.append(payload)
        return {"content": ModelReply(
            answer="Respuesta [99]", citations=[99], insufficient_evidence=False,
        ).model_dump_json()}

    monkeypatch.setattr(generation, "request_completion", complete)
    with pytest.raises(ModelFailure, match="invalid_model_citations"):
        generation.generate([{"role": "system", "content": "Usa solo el vídeo"}], "test-key",
                            evidence=SOURCE["segments"][:1])
    assert len(calls) == 2
    assert "Video citations failed validation after retry" in caplog.text


def test_web_failure_preserves_the_video_answer(monkeypatch):
    monkeypatch.setattr(generation, "settings", lambda: Settings(_env_file=None))
    reply = ModelReply(answer="Respuesta [1]", citations=[1], insufficient_evidence=False)

    def complete(request):
        if "tools" in json.loads(request.content):
            return httpx.Response(503)
        return httpx.Response(200, json={"choices": [{"finish_reason": "stop", "message": {
            "content": reply.model_dump_json(),
        }}]})

    client = httpx.AsyncClient(transport=httpx.MockTransport(complete))
    monkeypatch.setattr(generation.httpx, "AsyncClient", lambda: client)
    result = generation.generate([], "test-key", evidence=SOURCE["segments"][:1], web_messages=[])
    assert result.video == reply
    assert result.web_answer == ""
    assert result.web_sources == []


def test_http_health_and_request_guards(monkeypatch):
    config = Settings(_env_file=None, web_origin=ORIGIN)
    monkeypatch.setattr(main, "settings", lambda: config)
    client = TestClient(app)
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
    assert response.headers["cache-control"] == "no-store"
    assert client.post("/api/auth/google/challenge").status_code == 403
    assert client.post("/api/auth/google", headers={"Origin": ORIGIN}, content=b"x" * 100_000).status_code == 413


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


def test_delete_account_removes_all_personal_data_and_sessions(postgres, monkeypatch):
    monkeypatch.setattr(chats, "load_transcript", lambda _: SOURCE)
    monkeypatch.setattr(turns, "generate", lambda *_args, **_kwargs: GeneratedTurn(
        ModelReply(answer="Respuesta [1]", citations=[1], insufficient_evidence=False),
    ))
    owner = login_client(monkeypatch, "owner")
    other_session = login_client(monkeypatch, "owner")
    other_user = login_client(monkeypatch, "other")
    owner_id = owner.get("/api/auth/me").json()["id"]
    assert other_session.get("/api/auth/me").json()["id"] == owner_id

    def populate(client):
        response = client.post("/api/chats", json={"url": f"https://youtu.be/{VIDEO}"})
        assert response.status_code == 201
        chat = response.json()
        path = f"/api/chats/{chat['id']}"
        assert client.put(f"{path}/tags", json={"tags": ["Ciencia"]}).status_code == 200
        assert client.post("/api/prompts", json={"title": "Resumen", "instructions": "Resume"}).status_code == 201
        assert client.post(f"{path}/turns", json={
            "operation_id": str(uuid4()), "question": "Pregunta", "context_version": chat["context_version"],
        }).status_code == 201
        return path

    populate(owner)
    other_chat = populate(other_user)
    assert TestClient(app, headers={"Origin": ORIGIN}).delete("/api/auth/me").status_code == 401
    assert owner.delete("/api/auth/me", headers={"Origin": "http://wrong.example"}).status_code == 403
    assert owner.get("/api/usage").json()["user_used"] == 1
    assert owner.delete("/api/auth/me").status_code == 204
    assert owner.cookies.get(auth.SESSION_COOKIE) is None
    assert other_session.get("/api/auth/me").status_code == 401
    assert other_user.get(other_chat).status_code == 200
    assert len(other_user.get(f"{other_chat}/turns").json()["items"]) == 1
    assert other_user.get("/api/usage").json()["global_used"] == 2

    with engine().connect() as db:
        for table in ("accounts", "sessions", "chats", "turns", "tags", "chat_tags", "saved_prompts", "operations", "sources"):
            assert db.execute(text(f"SELECT count(*) FROM {table}")).scalar_one() == 1, table
        assert db.execute(text("SELECT count(*) FROM daily_quotas WHERE scope = :scope"),
                          {"scope": owner_id}).scalar_one() == 0

    recreated = login_client(monkeypatch, "owner")
    assert recreated.get("/api/auth/me").json()["id"] != owner_id
    assert recreated.get("/api/chats").json()["items"] == []
    assert recreated.get("/api/prompts").json()["items"] == []
    assert recreated.post("/api/chats", json={"url": f"https://youtu.be/{VIDEO}"}).status_code == 201
    with ThreadPoolExecutor(max_workers=2) as pool:
        deletions = [pool.submit(client.delete, "/api/auth/me") for client in (other_user, recreated)]
        assert [deletion.result().status_code for deletion in deletions] == [204, 204]
    with engine().connect() as db:
        assert db.execute(text("SELECT count(*) FROM sources")).scalar_one() == 0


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
        assert chat["published_on"] == PUBLISHED_ON.isoformat()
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
    newer_chat = create(first)
    assert [item["id"] for item in first.get("/api/chats").json()["items"]] == [newer_chat, chat]

    entered, release = Event(), Event()
    calls = []

    def fake_generator(messages, _key, *, evidence, web_messages):
        assert web_messages is None
        calls.append(messages)
        if len(calls) == 1:
            entered.set()
            assert release.wait(5)
        return GeneratedTurn(ModelReply(answer="Respuesta [1]", citations=[1], insufficient_evidence=False))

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
    history = first.get("/api/chats").json()["items"]
    assert [item["id"] for item in history] == [chat, newer_chat]
    assert history[0]["updated_at"] == result.json()["created_at"]
    assert result.json()["citations"] == SOURCE["segments"][:1]
    assert json.loads(calls[0][1]["content"])["video_metadata"] == {
        "title": SOURCE["title"], **CHANNEL_CONTEXT, "published_on": PUBLISHED_ON.isoformat(),
    }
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


def test_turn_rag_is_opt_in_and_citations_use_only_selected_subtitles(postgres, monkeypatch):
    segments = [
        {**SOURCE["segments"][0], "text": "Moby Dick trata de una persecución obsesiva."},
        {**SOURCE["segments"][1], "text": "También hablamos de Hojas de hierba."},
        {**SOURCE["segments"][2], "text": "Otro libro es Las uvas de la ira."},
    ]
    monkeypatch.setattr(chats, "load_transcript", lambda _: {**SOURCE, "segments": segments})
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    settings.cache_clear()
    monkeypatch.setattr(rag, "transcripts", rag.TranscriptCache())
    calls = []
    rewrites = []
    histories = []
    query = "Moby Dick comentarios"

    async def fake_completion(_client, _key, _timeout, payload):
        assert payload["response_format"]["json_schema"]["name"] == "rag_query"
        rewrites.append(json.loads(payload["messages"][1]["content"]))
        return {"content": json.dumps({"query": query})}

    async def fake_embeddings(_config, texts, *, document, deadline):
        calls.append((document, texts))
        return [[1.0] + [0.0] * (rag.DIMENSIONS - 1) for _ in texts]

    def fake_generator(messages, _key, *, evidence, web_messages):
        assert evidence == segments[:1]
        payload = json.loads(messages[1]["content"])
        assert payload["evidence"] == [{"id": 1, "text": segments[0]["text"]}]
        histories.append(payload["history"])
        assert web_messages is None
        answer = "Trata de una persecución obsesiva [1]" if payload["history"] else "**Moby Dick** [1]"
        return GeneratedTurn(ModelReply(answer=answer, citations=[1], insufficient_evidence=False))

    monkeypatch.setattr(generation, "request_completion", fake_completion)
    monkeypatch.setattr(rag, "fetch_embeddings", fake_embeddings)
    monkeypatch.setattr(turns, "generate", fake_generator)
    client = login_client(monkeypatch, "rag-owner")
    chat = client.post("/api/chats", json={"url": f"https://youtu.be/{VIDEO}"}).json()
    path = f"/api/chats/{chat['id']}"
    selected = client.patch(f"{path}/range", json={"start": 0, "end": 5}).json()
    body = {"context_version": selected["context_version"], "question": "¿Qué obras norteamericanas se mencionan?"}
    direct = client.post(f"{path}/turns", json={**body, "operation_id": str(uuid4())})
    assert direct.status_code == 201
    assert direct.json()["status"] == "completed"
    assert direct.json()["rag_search"] is None
    assert not rewrites
    assert not calls

    enabled = {**body, "operation_id": str(uuid4()), "use_rag": True, "question": "¿Qué comentan sobre esas obras?"}
    result = client.post(f"{path}/turns", json=enabled)
    assert result.status_code == 201
    reply = result.json()
    assert reply["status"] == "completed", reply
    assert reply["citations"] == [{**segments[0], "excerpt": segments[0]["text"]}]
    prior = [{"question": body["question"], "prompt": None, "answer": "**Moby Dick**"}]
    assert histories == [[], prior]
    assert reply["rag_search"] == {"query": query, "segments": segments[:1]}
    listed = client.get(f"{path}/turns").json()["items"]
    assert next(item["rag_search"] for item in listed if item["id"] == reply["id"]) == reply["rag_search"]
    assert calls == [
        (True, [" ".join(segment["text"] for segment in segments)]),
        (True, [segments[0]["text"]]),
        (False, [query]),
    ]
    assert client.post(f"{path}/turns", json=enabled).json() == reply
    assert client.post(f"{path}/turns", json={**enabled, "use_rag": False}).status_code == 409
    assert len(calls) == 3
    assert rewrites == [{
        "question": enabled["question"], "saved_instructions": None, "language": SOURCE["language"], "history": prior,
    }]


def test_rag_turn_fits_a_range_that_exceeds_the_direct_context_budget(postgres, monkeypatch):
    segments = [
        {"id": 1, "start": 0, "end": 30, "text": "Material de introducción. " * 2_000},
        {"id": 2, "start": 30, "end": 60, "text": "MatX diseña aceleradores."},
    ]
    monkeypatch.setattr(chats, "load_transcript", lambda _: {**SOURCE, "duration": 60, "segments": segments})
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setenv("MAX_CONTEXT_TOKENS", "8000")
    settings.cache_clear()
    monkeypatch.setattr(rag, "transcripts", rag.TranscriptCache())

    async def fake_embeddings(_config, texts, *, document, deadline):
        return [[1.0] + [0.0] * (rag.DIMENSIONS - 1) for _ in texts]

    async def fake_completion(*_):
        return {"content": '{"query": "MatX aceleradores"}'}

    def fake_generator(messages, _key, *, evidence, web_messages):
        assert evidence == segments[1:]
        assert generation.input_token_bound(messages) <= 8000
        return GeneratedTurn(ModelReply(answer="Diseña aceleradores [2]", citations=[2], insufficient_evidence=False))

    monkeypatch.setattr(generation, "request_completion", fake_completion)
    monkeypatch.setattr(rag, "fetch_embeddings", fake_embeddings)
    monkeypatch.setattr(turns, "generate", fake_generator)
    client = login_client(monkeypatch, "rag-large-range-owner")
    chat = client.post("/api/chats", json={"url": f"https://youtu.be/{VIDEO}"}).json()
    path = f"/api/chats/{chat['id']}/turns"
    body = {"context_version": chat["context_version"], "question": "¿Qué diseña MatX?"}

    direct = client.post(path, json={**body, "operation_id": str(uuid4())})
    assert direct.status_code == 422
    assert direct.json()["detail"]["code"] == "context_too_large"
    retrieved = client.post(path, json={**body, "operation_id": str(uuid4()), "use_rag": True})
    assert retrieved.status_code == 201
    assert retrieved.json()["status"] == "completed"
    assert [citation["id"] for citation in retrieved.json()["citations"]] == [2]
    assert retrieved.json()["rag_search"] == {"query": "MatX aceleradores", "segments": segments[1:]}


def test_deleting_one_turn_preserves_the_other_turn_and_the_saved_prompt(postgres, monkeypatch):
    monkeypatch.setattr(chats, "load_transcript", lambda _: SOURCE)
    web_sources = [{"url": "https://example.org/reference", "title": "Referencia"}]

    def fake_generator(_messages, _key, *, evidence, web_messages):
        reply = ModelReply(answer="Respuesta [1]", citations=[1], insufficient_evidence=False)
        return GeneratedTurn(reply, "Información externa [1]", web_sources) if web_messages else GeneratedTurn(reply)

    monkeypatch.setattr(turns, "generate", fake_generator)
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
                                             "question": "Otra pregunta", "allow_external_knowledge": True}).json()
    assert removed["web_sources"] == []
    assert kept["web_sources"] == web_sources
    assert kept["web_answer"] == "Información externa [1]"
    assert kept["answer"] == "Respuesta [1]"
    assert client.get(f"{path}/operations/{kept['operation_id']}").json()["web_sources"] == web_sources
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
    legacy = {key: value for key, value in SOURCE.items() if key not in {"channel_name", "video_description", "published_on"}}
    monkeypatch.setattr(chats, "load_transcript", lambda _: legacy)
    client = login_client(monkeypatch, "legacy-owner")
    other = login_client(monkeypatch, "other-account")
    original = client.post("/api/chats", json={"url": f"https://youtu.be/{VIDEO}"}).json()
    path = f"/api/chats/{original['id']}"
    assert original["video_description"] is None
    assert original["published_on"] is None

    def metadata(identifier, _timeout):
        assert identifier == VIDEO
        return {"description": f"\n{VIDEO_DESCRIPTION}\n", "uploader": CHANNEL_CONTEXT["channel_name"],
                "upload_date": "20241008"}

    monkeypatch.setattr(transcripts, "video_metadata", metadata)
    params = {"include_video_metadata": "true"}
    assert other.get(f"{path}/subtitles", params=params).status_code == 404
    assert client.get(f"{path}/subtitles").json() == []
    assert client.get(path).json()["video_description"] is None

    response = client.get(f"{path}/subtitles", params=params)
    assert response.json() == {"tracks": [], "video_description": VIDEO_DESCRIPTION,
                               "channel_name": CHANNEL_CONTEXT["channel_name"], "published_on": PUBLISHED_ON.isoformat()}
    assert client.get("/api/chats").json()["items"] == [{
        **original, "video_description": VIDEO_DESCRIPTION, "channel_name": CHANNEL_CONTEXT["channel_name"],
        "published_on": PUBLISHED_ON.isoformat(),
    }]
    assert client.get(f"{path}/transcript").json()["segments"] == SOURCE["segments"]


def test_switching_subtitles_preserves_range_and_previous_turn_source(postgres, monkeypatch):
    selection = {"language": "ja", "kind": "automatic"}
    available = [
        {"language": "es", "kind": "manual", "locale": "es", "name": "Spanish"},
        {**selection, "locale": "ja", "name": "Japanese"},
    ]
    japanese = [{"id": 1, "start": 0, "end": 5, "text": "日本語の字幕"}]
    spanish = [SOURCE["segments"][0], {**SOURCE["segments"][1], "text": "en el vídeo. Otra frase."}]
    spanish_citations = [{**spanish[0], "excerpt": "Contenido permitido en el vídeo."}]
    alternate = {**SOURCE, **selection, "version": "b" * 64, "segments": japanese}

    def load(identifier, requested=None):
        assert identifier == VIDEO
        if requested is None:
            return {**SOURCE, "segments": spanish, "subtitle_tracks": available}
        if requested == ("ja", "automatic"):
            return {**alternate, "subtitle_tracks": available}
        raise error(422, "subtitle_track_unavailable")

    monkeypatch.setattr(chats, "load_transcript", load)
    monkeypatch.setattr(chats, "list_subtitle_tracks", lambda _: available)
    monkeypatch.setattr(turns, "generate", lambda *_, **__: GeneratedTurn(ModelReply(
        answer="Respuesta [1]", citations=[1], insufficient_evidence=False,
    )))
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
    assert client.post(f"{path}/turns", json=first).json()["citations"] == spanish_citations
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
    assert history[1]["citations"] == spanish_citations
    original = client.get(f"{path}/operations/{first['operation_id']}").json()
    assert original["source_version"] == SOURCE["version"]
    assert original["citations"] == spanish_citations
    assert client.post(f"{path}/turns", json=first).json()["citations"] == spanish_citations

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

    assert client.delete(f"{path}/turns/{history[1]['id']}").status_code == 204
    with engine().connect() as db:
        assert set(db.execute(text("SELECT version FROM sources")).scalars()) == {"b" * 64, "c" * 64}

    assert client.delete(f"{path}/turns").status_code == 204
    with engine().connect() as db:
        assert db.execute(text("SELECT version FROM sources")).scalar_one() == "c" * 64

    alternate.update(version="d" * 64)
    monkeypatch.setattr(chats, "load_transcript", load)
    assert client.post(refresh_path).status_code == 200
    with engine().connect() as db:
        assert db.execute(text("SELECT version FROM sources")).scalar_one() == "d" * 64

    assert client.delete(path).status_code == 204
    with engine().connect() as db:
        assert db.execute(text("SELECT count(*) FROM sources")).scalar_one() == 0
