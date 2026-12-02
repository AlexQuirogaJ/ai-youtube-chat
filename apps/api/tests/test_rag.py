import asyncio
import json
from time import monotonic
from types import SimpleNamespace

import httpx
import pyarrow as pa
import pytest

from app import rag
from app.config import Settings


def vector(*, relevant):
    return [float(relevant), float(not relevant)] + [0.0] * (rag.DIMENSIONS - 2)


def test_gemini_documents_and_query_use_separate_requests(monkeypatch):
    real_client = httpx.AsyncClient
    config = Settings(_env_file=None, gemini_api_key="test-key")
    calls = []

    def respond(request):
        assert request.headers["x-goog-api-key"] == "test-key"
        body = json.loads(request.content)
        calls.append((request.url.path, body))
        if request.url.path.endswith(":batchEmbedContents"):
            return httpx.Response(200, json={"embeddings": [
                {"values": vector(relevant=True)} for _ in body["requests"]
            ]})
        return httpx.Response(200, json={"embedding": {"values": vector(relevant=True)}})

    monkeypatch.setattr(rag.httpx, "AsyncClient", lambda **kwargs: real_client(
        transport=httpx.MockTransport(respond), **kwargs
    ))
    monkeypatch.setattr(rag, "BATCH_SIZE", 2)
    deadline = monotonic() + 5
    assert len(asyncio.run(rag.fetch_embeddings(config, ["a", "b", "c"], document=True, deadline=deadline))) == 3
    assert len(asyncio.run(rag.fetch_embeddings(config, ["pregunta"], document=False, deadline=deadline))) == 1
    assert [len(body["requests"]) for _, body in calls[:2]] == [2, 1]
    assert all(path.endswith("/gemini-embedding-001:batchEmbedContents") for path, _ in calls[:2])
    assert calls[0][1]["requests"][0]["taskType"] == "RETRIEVAL_DOCUMENT"
    assert calls[-1][0].endswith("/gemini-embedding-001:embedContent")
    assert calls[-1][1]["taskType"] == "RETRIEVAL_QUERY"


def test_chunks_prefer_sentence_boundary_and_preserve_subtitles():
    subtitles = [
        {"id": 1, "start": 0, "end": 13, "text": "Fin de frase."},
        {"id": 2, "start": 13, "end": 15, "text": "Frase sin cerrar"},
        {"id": 3, "start": 15, "end": 20, "text": "que continúa."},
    ]
    assert list(rag.group_subtitles(subtitles, 15)) == [(subtitles[:1], 13), (subtitles[1:], 20)]
    subtitles[0]["text"] = "sin puntuación"
    assert list(rag.group_subtitles(subtitles, 15))[0] == (subtitles[:2], 15)


def test_gemini_retries_a_timed_out_batch_once(monkeypatch):
    real_client = httpx.AsyncClient
    requests = []

    def respond(request):
        requests.append(request.content)
        if len(requests) == 1:
            raise httpx.ReadTimeout("slow batch", request=request)
        return httpx.Response(200, json={"embeddings": [{"values": vector(relevant=True)}]})

    monkeypatch.setattr(rag.httpx, "AsyncClient", lambda **kwargs: real_client(
        transport=httpx.MockTransport(respond), **kwargs
    ))
    config = Settings(_env_file=None, gemini_api_key="test-key")
    result = asyncio.run(rag.fetch_embeddings(config, ["texto"], document=True, deadline=monotonic() + 5))
    assert result == [vector(relevant=True)]
    assert len(requests) == 2
    assert requests[0] == requests[1]


def test_lancedb_hybrid_range_and_cache(monkeypatch):
    calls = []

    async def fake_embeddings(_config, texts, *, document, deadline):
        calls.append((document, texts))
        return [vector(relevant=not document or "MatX" in text) for text in texts]

    monkeypatch.setattr(rag, "fetch_embeddings", fake_embeddings)
    monkeypatch.setattr(rag, "transcripts", rag.TranscriptCache())
    config = Settings(_env_file=None, rag_max_results=1)
    subtitles = [
        {"id": 1, "start": 0, "end": 15, "text": "MatX MatX MatX fuera del rango."},
        {"id": 2, "start": 15, "end": 30, "text": "Otra empresa sin relación."},
        {"id": 3, "start": 30, "end": 45, "text": "Este pasaje trata sobre MatX."},
        {"id": 4, "start": 45, "end": 50, "text": "Otro tema."},
        {"id": 5, "start": 50, "end": 60, "text": "Continuación que queda fuera."},
    ]
    source = SimpleNamespace(video_id="12345678901", version="v1", segments=subtitles)
    assert rag.retrieve(config, source, subtitles[1:3], 15, 45, "¿MatX?") == subtitles[2:3]
    assert rag.retrieve(config, source, subtitles[1:2], 15, 30, "¿MatX?") == subtitles[1:2]
    assert [document for document, _ in calls] == [True, False, False]
    # This range contains a valid subtitle but no full chunk in the cached table.
    assert rag.retrieve(config, source, subtitles[3:4], 45, 50, "tema") == subtitles[3:4]
    assert calls[-2] == (True, [subtitles[3]["text"]])
    assert rag.retrieve(config, source, subtitles[1:3], 15, 45, "sincoincidencias") == subtitles[2:3]


def test_weighted_rrf_prefers_vector_only_hit_over_bm25_only_hit():
    vector_hits = pa.table({"_rowid": [1, 3], "chunk_id": [1, 3]})
    bm25_hits = pa.table({"_rowid": [2, 3], "chunk_id": [2, 3]})
    result = rag.WeightedRRFReranker().rerank_hybrid("libros recomendados", vector_hits, bm25_hits)
    assert result["chunk_id"].to_pylist() == [3, 1, 2]
    assert result["_relevance_score"].to_pylist() == pytest.approx([1 / 62, 0.6 / 61, 0.4 / 61])


@pytest.mark.parametrize(("dotenv", "chunk_seconds", "max_results"), [
    ("", 15, 20),
    ("RAG_CHUNK_SECONDS=10\nRAG_MAX_RESULTS=3\n", 10, 3),
])
def test_hybrid_search_uses_configured_chunk_size_and_limit(monkeypatch, tmp_path, dotenv, chunk_seconds, max_results):
    async def fake_embeddings(_config, texts, **_options):
        return [vector(relevant=True) for _ in texts]

    monkeypatch.delenv("RAG_CHUNK_SECONDS", raising=False)
    monkeypatch.delenv("RAG_MAX_RESULTS", raising=False)
    monkeypatch.setattr(rag, "fetch_embeddings", fake_embeddings)
    monkeypatch.setattr(rag, "transcripts", rag.TranscriptCache())
    env_file = tmp_path / ".env"
    env_file.write_text(dotenv)
    config = Settings(_env_file=env_file)
    assert (config.rag_chunk_seconds, config.rag_max_results) == (chunk_seconds, max_results)
    # Each subtitle is one complete chunk, so the evidence count matches the fragment count.
    subtitles = [
        {"id": index + 1, "start": index * chunk_seconds, "end": (index + 1) * chunk_seconds,
         "text": f"Pasaje {index}."}
        for index in range(24)
    ]
    source = SimpleNamespace(video_id="12345678901", version="v1", segments=subtitles)
    evidence = rag.retrieve(config, source, subtitles, 0, 24 * chunk_seconds, "Pasaje")
    assert len(evidence) == max_results


def test_cache_evicts_least_recently_used_transcript(monkeypatch):
    built = []

    def build(_config, source, _deadline):
        built.append(source.version)
        return SimpleNamespace(size_bytes=10)

    monkeypatch.setattr(rag, "build_index", build)
    config = Settings(_env_file=None, rag_cache_max_bytes=20)
    cache = rag.TranscriptCache()
    deadline = monotonic() + 5
    for version in ("one", "two", "one", "three", "two"):
        cache.get(config, SimpleNamespace(video_id="12345678901", version=version), deadline)
    assert built == ["one", "two", "three", "two"]
    assert cache.size_bytes == 20
