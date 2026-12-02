import asyncio
import logging
import math
import re
from collections import OrderedDict, defaultdict
from concurrent.futures import Future
from dataclasses import dataclass
from datetime import timedelta
from threading import BoundedSemaphore, Lock
from time import monotonic

import httpx
import lancedb
import pyarrow as pa
from lancedb.index import FTS
from lancedb.rerankers import Reranker
from lancedb.table import Table

from .config import Settings
from .generation import ModelFailure


CUT_MARGIN_SECONDS = 3
OVERLAP_SECONDS = 5
DIMENSIONS = 768
BATCH_SIZE = 32
EMBED_INPUT_BYTES = 2_000
RRF_K = 60
VECTOR_WEIGHT = 0.6
BM25_WEIGHT = 0.4
GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models"
SENTENCE_END = re.compile(r"[.!?。！？][\s\"'”’»）)\]]*$")
logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Chunk:
    start_ms: float
    end_ms: float
    subtitle_ids: tuple[int, ...]


@dataclass(frozen=True)
class TranscriptIndex:
    table: Table
    chunks: list[Chunk]
    size_bytes: int


class WeightedRRFReranker(Reranker):
    def rerank_hybrid(self, query: str, vector_results: pa.Table, fts_results: pa.Table) -> pa.Table:
        scores = defaultdict(float)
        for results, weight in ((vector_results, VECTOR_WEIGHT), (fts_results, BM25_WEIGHT)):
            if results.num_rows:
                for rank, row_id in enumerate(results["_rowid"].to_pylist(), start=1):
                    scores[row_id] += weight / (RRF_K + rank)

        combined = self.merge_results(vector_results, fts_results).select(["_rowid", "chunk_id"])
        relevance = [scores[row_id] for row_id in combined["_rowid"].to_pylist()]
        return combined.append_column("_relevance_score", pa.array(relevance, type=pa.float32())).sort_by(
            [("_relevance_score", "descending")]
        )


def remaining_seconds(deadline):
    remaining = deadline - monotonic()
    if remaining <= 0:
        raise TimeoutError
    return remaining


def group_subtitles(segments, chunk_seconds):
    start = 0
    while start < len(segments):
        target = segments[start]["start"] + chunk_seconds
        end = start
        latest_end = segments[start]["end"]
        candidates = []
        while end < len(segments):
            segment = segments[end]
            if end > start and segment["start"] >= target + CUT_MARGIN_SECONDS:
                break
            latest_end = max(latest_end, segment["end"])
            distance = abs(latest_end - target)
            sentence_boundary = distance <= CUT_MARGIN_SECONDS and SENTENCE_END.search(segment["text"])
            candidates.append((not sentence_boundary, distance, -end, latest_end))
            end += 1

        if end == len(segments) and latest_end <= target:
            yield segments[start:end], latest_end
            break
        _, _, last, chunk_end = min(candidates)
        end = -last + 1
        yield segments[start:end], chunk_end
        if end == len(segments):
            break
        next_start = end
        while next_start > start + 1 and segments[next_start - 1]["start"] >= chunk_end - OVERLAP_SECONDS:
            next_start -= 1
        start = next_start


def embedding_request(model, content, *, document):
    text = content.encode()[:EMBED_INPUT_BYTES].decode(errors="ignore")
    request = {"model": f"models/{model}", "outputDimensionality": DIMENSIONS}
    if model == "gemini-embedding-001":
        request["taskType"] = "RETRIEVAL_DOCUMENT" if document else "RETRIEVAL_QUERY"
    if model.startswith("gemini-embedding-2"):
        text = f"title: none | text: {text}" if document else f"task: search result | query: {text}"
    return {**request, "content": {"parts": [{"text": text}]}}


async def fetch_embeddings(config, texts, *, document, deadline):
    model = config.gemini_embedding_model
    headers = {"x-goog-api-key": config.gemini_api_key}
    requests = [embedding_request(model, value, document=document) for value in texts]
    concurrency = asyncio.Semaphore(3)
    async with asyncio.timeout(remaining_seconds(deadline)):
        async with httpx.AsyncClient(headers=headers, timeout=httpx.Timeout(10, connect=4)) as client:
            async def fetch(batch):
                method, body = ("batchEmbedContents", {"requests": batch}) if document else ("embedContent", batch[0])
                async with concurrency:
                    url = f"{GEMINI_URL}/{model}:{method}"
                    try:
                        response = await client.post(url, json=body)
                    except httpx.TimeoutException:
                        response = await client.post(url, json=body)
                response.raise_for_status()
                data = response.json()
                embeddings = data["embeddings"] if document else [data["embedding"]]
                vectors = [entry["values"] for entry in embeddings]
                if len(vectors) != len(batch) or any(
                    len(vector) != DIMENSIONS or not any(vector) or not all(
                        isinstance(value, (int, float)) and math.isfinite(value) and abs(value) <= 3.4e38
                        for value in vector
                    ) for vector in vectors
                ):
                    raise ValueError("invalid embedding response")
                return vectors

            batches = await asyncio.gather(*(
                fetch(requests[offset:offset + BATCH_SIZE]) for offset in range(0, len(requests), BATCH_SIZE)
            ))
    return [vector for batch in batches for vector in batch]


def build_index(config, source, deadline, *, segments=None):
    chunks = []
    texts = []
    segments = sorted(source.segments if segments is None else segments,
                      key=lambda segment: (segment["start"], segment["id"]))
    for group, end in group_subtitles(segments, config.rag_chunk_seconds):
        chunks.append(Chunk(group[0]["start"] * 1000, end * 1000, tuple(segment["id"] for segment in group)))
        texts.append(" ".join(segment["text"] for segment in group))

    vectors = asyncio.run(fetch_embeddings(config, texts, document=True, deadline=deadline))
    data = pa.table({
        "chunk_id": range(len(chunks)),
        "video_id": [source.video_id] * len(chunks),
        "source_version": [source.version] * len(chunks),
        "start_ms": [chunk.start_ms for chunk in chunks],
        "end_ms": [chunk.end_ms for chunk in chunks],
        "subtitle_ids": [chunk.subtitle_ids for chunk in chunks],
        "text": texts,
        "vector": pa.array(vectors, type=pa.list_(pa.float32(), DIMENSIONS)),
    })
    db = lancedb.connect("memory://")
    table = db.create_table("chunks", data=data)
    table.create_index("text", config=FTS(stem=False, remove_stop_words=False),
                       wait_timeout=timedelta(seconds=remaining_seconds(deadline)))
    # Include an allowance for the text index and per-table objects in the cache estimate.
    size_bytes = max(data.nbytes, table.stats()["total_bytes"]) + 2 * data["text"].nbytes + 65_536
    return TranscriptIndex(table, chunks, size_bytes)


class TranscriptCache:
    def __init__(self):
        self.entries = OrderedDict()
        self.building = {}
        self.size_bytes = 0
        self.lock = Lock()
        self.build_slots = BoundedSemaphore(2)

    def get(self, config, source, deadline):
        # Each table belongs to one immutable transcript version, so search only needs a time filter.
        key = (source.video_id, source.version, config.gemini_embedding_model, DIMENSIONS,
               config.rag_chunk_seconds, CUT_MARGIN_SECONDS, OVERLAP_SECONDS)
        with self.lock:
            if key in self.entries:
                self.entries.move_to_end(key)
                return self.entries[key]
            future = self.building.get(key)
            if future is None:
                self.building[key] = Future()
        if future is not None:
            return future.result(timeout=remaining_seconds(deadline))

        try:
            if not self.build_slots.acquire(timeout=remaining_seconds(deadline)):
                raise TimeoutError
            try:
                index = build_index(config, source, deadline)
            finally:
                self.build_slots.release()
        except BaseException as failure:
            with self.lock:
                self.building.pop(key).set_exception(failure)
            raise
        with self.lock:
            if index.size_bytes <= config.rag_cache_max_bytes:
                while self.size_bytes + index.size_bytes > config.rag_cache_max_bytes:
                    _, evicted = self.entries.popitem(last=False)
                    self.size_bytes -= evicted.size_bytes
                self.entries[key] = index
                self.size_bytes += index.size_bytes
            self.building.pop(key).set_result(index)
        return index


transcripts = TranscriptCache()


def retrieve(config, source, evidence, start, end, query):
    started = monotonic()
    deadline = started + config.rag_timeout
    start_ms, end_ms = start * 1000, end * 1000
    subtitle_ids = set()
    phase = "transcript index"
    try:
        index = transcripts.get(config, source, deadline)
        covered_ids = {
            subtitle_id for chunk in index.chunks
            if chunk.start_ms >= start_ms and chunk.end_ms <= end_ms
            for subtitle_id in chunk.subtitle_ids
        }
        if not covered_ids:
            # A narrow range can contain valid subtitles without containing a complete cached chunk.
            index = build_index(config, source, deadline, segments=evidence)
            covered_ids = {segment["id"] for segment in evidence}
        phase = "query embedding"
        vector, = asyncio.run(fetch_embeddings(config, [query], document=False, deadline=deadline))
        phase = "hybrid search"
        search = index.table.search(query_type="hybrid").vector(vector).text(query)
        hits = (search.distance_type("cosine")
                .where(f"start_ms >= {start_ms!r} AND end_ms <= {end_ms!r}", prefilter=True)
                .select(["chunk_id"]).limit(config.rag_max_results)
                .rerank(WeightedRRFReranker())
                .to_list(timeout=timedelta(seconds=remaining_seconds(deadline))))
        ranked_ids = [subtitle_id for hit in hits for subtitle_id in index.chunks[hit["chunk_id"]].subtitle_ids]
    except (TimeoutError, httpx.TimeoutException) as failure:
        logger.warning("Transcript retrieval timed out during %s after %.1f s (%s)",
                       phase, monotonic() - started, type(failure).__name__)
        raise ModelFailure("rag_timeout") from failure
    except (httpx.HTTPError, ValueError, RuntimeError, TypeError, KeyError) as failure:
        logger.warning("Transcript retrieval failed (%s)", type(failure).__name__)
        raise ModelFailure("rag_unavailable") from failure

    # Include eligible subtitles at the edges even when their indexed chunk crosses the range.
    ranked_ids.extend(segment["id"] for segment in evidence if segment["id"] not in covered_ids)
    eligible = {segment["id"]: segment for segment in evidence}
    candidates = []
    for subtitle_id in ranked_ids:
        if subtitle_id in eligible and subtitle_id not in subtitle_ids:
            subtitle_ids.add(subtitle_id)
            candidates.append(eligible[subtitle_id])
    return candidates
