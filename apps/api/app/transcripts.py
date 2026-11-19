import asyncio
import hashlib
import json
import math
import os
import re
import signal
import subprocess
import sys
from time import monotonic
from urllib.parse import parse_qs, urlsplit

import httpx

from .config import settings
from .errors import error


def video_id(url: str) -> str:
    try:
        parsed = urlsplit(url)
        if parsed.scheme not in {"https", "http"} or parsed.username or parsed.password or parsed.port:
            raise ValueError
        query = parse_qs(parsed.query, keep_blank_values=True, max_num_fields=50)
        if "list" in query:
            raise ValueError
        pieces = parsed.path.strip("/").split("/")
        if parsed.hostname == "youtu.be" and len(pieces) == 1:
            candidate = pieces[0]
        elif parsed.hostname in {"www.youtube.com", "youtube.com", "m.youtube.com"}:
            if parsed.path == "/watch" and len(query.get("v", [])) == 1:
                candidate = query["v"][0]
            elif len(pieces) == 2 and pieces[0] in {"shorts", "embed", "live"}:
                candidate = pieces[1]
            else:
                raise ValueError
        else:
            raise ValueError
        if not re.fullmatch(r"[A-Za-z0-9_-]{11}", candidate):
            raise ValueError
        return candidate
    except ValueError:
        raise error(422, "invalid_video_url") from None


def choose_track(metadata: dict, languages: tuple[str, ...]):
    for field, kind in (("subtitles", "manual"), ("automatic_captions", "automatic")):
        tracks = metadata.get(field) or {}
        for preferred in languages:
            matches = sorted(
                (key for key in tracks if key == preferred or key.startswith(preferred + "-")),
                key=lambda key: (key != preferred, key),
            )
            for language in matches:
                for track in tracks[language]:
                    url = track.get("url")
                    if track.get("ext") != "json3" or not isinstance(url, str):
                        continue
                    parsed = urlsplit(url)
                    if (
                        parsed.scheme == "https"
                        and parsed.netloc in {"www.youtube.com", "youtube.com"}
                        and parsed.path == "/api/timedtext"
                        and "tlang" not in parse_qs(parsed.query)
                    ):
                        return language, kind, url
    raise error(422, "subtitles_unavailable")


def normalize(payload: dict, duration: float) -> list[dict]:
    candidates = set()
    for event in payload.get("events", []):
        start, length = event.get("tStartMs"), event.get("dDurationMs")
        if type(start) is not int or type(length) is not int or start < 0 or length <= 0:
            continue
        if start + length > duration * 1000:
            continue
        raw = "".join(part.get("utf8", "") for part in event.get("segs", []))
        content = " ".join(raw.split()).replace("\x00", "")
        if content:
            candidates.add((start, start + length, content))
    return [
        {"id": index, "start": start / 1000, "end": end / 1000, "text": content}
        for index, (start, end, content) in enumerate(sorted(candidates), start=1)
    ]


def load_transcript(identifier: str) -> dict:
    config = settings()
    deadline = monotonic() + config.transcript_timeout
    try:
        command = [
            sys.executable, "-m", "yt_dlp", "--ignore-config", "--no-playlist",
            "--skip-download", "--no-warnings", "--no-progress", "--no-cache-dir", "--no-plugin-dirs",
            "--no-js-runtimes", "--js-runtimes", "node",
            "--socket-timeout", "5", "--retries", "0", "--extractor-retries", "0",
            "--print", "%(.{id,title,duration,subtitles,automatic_captions,live_status})j",
            f"https://www.youtube.com/watch?v={identifier}",
        ]
        environment = {
            name: os.environ[name]
            for name in ("PATH", "PYTHONPATH", "LANG", "SSL_CERT_FILE", "SSL_CERT_DIR")
            if name in os.environ
        }
        with subprocess.Popen(
            command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True, env=environment,
        ) as process:
            try:
                stdout, stderr = process.communicate(timeout=config.transcript_timeout)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
                process.communicate()
                raise
            if process.returncode:
                raise subprocess.CalledProcessError(process.returncode, command, stdout, stderr)
        metadata = json.loads(stdout)
    except subprocess.TimeoutExpired:
        raise error(504, "transcript_timeout") from None
    except subprocess.CalledProcessError as exc:
        stderr = exc.stderr.lower()
        if b"http error 429" in stderr or b"sign in to confirm" in stderr:
            raise error(503, "video_provider_unavailable") from None
        if any(marker in stderr for marker in (b"private video", b"video unavailable", b"members-only")):
            raise error(422, "video_unavailable") from None
        raise error(503, "transcript_unavailable") from None
    except (ValueError, OSError):
        raise error(503, "transcript_unavailable") from None

    duration = metadata.get("duration")
    if (
        metadata.get("id") != identifier or metadata.get("live_status") in {"is_live", "is_upcoming"}
        or not isinstance(duration, (int, float)) or not math.isfinite(duration) or duration <= 0
    ):
        raise error(422, "video_unavailable")
    if duration > config.max_video_seconds:
        raise error(422, "video_too_long", max_seconds=config.max_video_seconds)

    language, kind, url = choose_track(metadata, config.subtitle_languages)
    remaining = deadline - monotonic()
    if remaining <= 0:
        raise error(504, "transcript_timeout")
    try:
        data = asyncio.run(download_track(url, remaining, config.max_subtitle_bytes))
        segments = normalize(json.loads(data), duration)
    except (TimeoutError, httpx.TimeoutException):
        raise error(504, "transcript_timeout") from None
    except (httpx.HTTPError, ValueError, TypeError, AttributeError):
        raise error(503, "transcript_unavailable") from None
    if not segments:
        raise error(422, "subtitles_unavailable")

    version_data = {
        "video_id": identifier, "title": str(metadata.get("title") or identifier).replace("\x00", "")[:500],
        "duration": duration, "language": language[:50], "kind": kind, "segments": segments,
    }
    version = hashlib.sha256(json.dumps(version_data, sort_keys=True).encode()).hexdigest()
    return {**version_data, "version": version}


async def download_track(url, remaining, max_bytes):
    buffer = bytearray()
    async with asyncio.timeout(remaining), httpx.AsyncClient(follow_redirects=False) as client:
        async with client.stream("GET", url) as response:
            response.raise_for_status()
            async for chunk in response.aiter_bytes():
                if len(buffer) + len(chunk) > max_bytes:
                    raise error(422, "transcript_too_large")
                buffer.extend(chunk)
    return buffer
