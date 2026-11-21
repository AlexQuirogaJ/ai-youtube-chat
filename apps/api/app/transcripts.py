import asyncio
import hashlib
import json
import math
import os
import re
import signal
import subprocess
import sys
from datetime import date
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


def subtitle_tracks(metadata: dict) -> dict[tuple[str, str], dict]:
    tracks = {}
    originals = set()
    for field, kind in (("subtitles", "manual"), ("automatic_captions", "automatic")):
        for code, formats in (metadata.get(field) or {}).items():
            for track in formats:
                url = track.get("url")
                if track.get("ext") != "json3" or not isinstance(url, str):
                    continue
                parsed = urlsplit(url)
                if (parsed.scheme, parsed.netloc, parsed.path) not in {
                    ("https", "www.youtube.com", "/api/timedtext"),
                    ("https", "youtube.com", "/api/timedtext"),
                }:
                    continue
                query = parse_qs(parsed.query, keep_blank_values=True)
                if "tlang" in query:
                    continue
                original = kind == "automatic" and code.endswith("-orig")
                # yt-dlp exposes the original automatic track under two aliases.
                language = code.removesuffix("-orig") if original else code
                if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,49}", language):
                    continue
                locale = query.get("lang", [language])[0] or language
                if original:
                    originals.add(locale.casefold())
                key = (language, kind)
                option = {"url": url, "locale": locale, "name": optional_text(track.get("name"), 120)}
                if original:
                    tracks[key] = option
                else:
                    tracks.setdefault(key, option)

    # yt-dlp gives original audio formats a language preference of 10.
    audio_languages = {
        fmt["language"].casefold() for fmt in (metadata.get("formats") or [])
        if fmt.get("language_preference") == 10 and fmt.get("language")
    } or originals
    audio_bases = {language.split("-", 1)[0] for language in audio_languages}

    def priority(item):
        (language, kind), track = item
        code = track["locale"].casefold()
        base = code.split("-", 1)[0]
        original_audio = base in audio_bases
        variant = (language != track["locale"], code, language)
        if kind == "manual" and original_audio:
            return (0, code not in audio_languages, *variant)
        if base == "en":
            return (1, kind != "manual", code != "en", *variant)
        if original_audio:
            return (2, code not in audio_languages, *variant)
        return (3, kind != "manual", *variant)

    return dict(sorted(tracks.items(), key=priority))


def describe_tracks(tracks):
    return [
        {"language": language, "kind": kind, "locale": track["locale"], "name": track["name"]}
        for (language, kind), track in tracks.items()
    ]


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


def yt_dlp_metadata(url: str, timeout: float, *options: str) -> dict:
    command = [
        sys.executable, "-m", "yt_dlp", "--ignore-config",
        "--skip-download", "--no-warnings", "--no-progress", "--no-cache-dir", "--no-plugin-dirs",
        "--no-js-runtimes", "--js-runtimes", "node",
        "--socket-timeout", "5", "--retries", "0", "--extractor-retries", "0",
        *options, url,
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
            stdout, stderr = process.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGKILL)
            process.communicate()
            raise
        if process.returncode:
            raise subprocess.CalledProcessError(process.returncode, command, stdout, stderr)
    metadata = json.loads(stdout)
    if not isinstance(metadata, dict):
        raise ValueError("Expected yt-dlp metadata")
    return metadata


def optional_text(value: object, limit: int) -> str | None:
    if isinstance(value, str):
        return value.replace("\x00", "").strip()[:limit] or None
    return None


def load_channel_metadata(channel_id: object, deadline: float) -> dict:
    if not isinstance(channel_id, str) or not re.fullmatch(r"UC[A-Za-z0-9_-]{22}", channel_id):
        return {}
    remaining = min(3, deadline - monotonic())
    if remaining <= 0:
        return {}
    try:
        metadata = yt_dlp_metadata(
            f"https://www.youtube.com/channel/{channel_id}/about", remaining,
            "--flat-playlist", "--playlist-items", "0", "--print", "playlist:%(.{channel_id,channel,description})j",
        )
    except (subprocess.SubprocessError, ValueError, OSError):
        return {}
    return metadata if metadata.get("channel_id") == channel_id else {}


def video_metadata(identifier: str, timeout: float) -> dict:
    try:
        result = yt_dlp_metadata(
            f"https://www.youtube.com/watch?v={identifier}", timeout,
            "--no-playlist", "--print",
            '{"video":%(.{id,title,description,channel,channel_id,uploader,upload_date,release_date,release_timestamp,'
            'duration,subtitles,automatic_captions,live_status})j,'
            '"formats":%(formats.:.{language,language_preference}|[])j}',
        )
        metadata = {**result["video"], "formats": result["formats"]}
    except subprocess.TimeoutExpired:
        raise error(504, "transcript_timeout") from None
    except subprocess.CalledProcessError as exc:
        stderr = exc.stderr.lower()
        if b"http error 429" in stderr or b"sign in to confirm" in stderr:
            raise error(503, "video_provider_unavailable") from None
        if any(marker in stderr for marker in (b"private video", b"video unavailable", b"members-only")):
            raise error(422, "video_unavailable") from None
        raise error(503, "transcript_unavailable") from None
    except (ValueError, OSError, KeyError, TypeError):
        raise error(503, "transcript_unavailable") from None

    duration = metadata.get("duration")
    if (
        metadata.get("id") != identifier or metadata.get("live_status") in {"is_live", "is_upcoming"}
        or not isinstance(duration, (int, float)) or not math.isfinite(duration) or duration <= 0
    ):
        raise error(422, "video_unavailable")
    return metadata


def describe_video(metadata: dict, channel_name: object = None) -> dict:
    dates = (metadata.get("release_date") if metadata.get("release_timestamp") else None, metadata.get("upload_date"))
    published_on = None
    for value in dates:
        if isinstance(value, str) and re.fullmatch(r"[0-9]{8}", value):
            try:
                published_on = date.fromisoformat(value)
                break
            except ValueError:
                continue
    return {
        "video_description": optional_text(metadata.get("description"), 5000),
        "published_on": published_on,
        "channel_name": (
            optional_text(metadata.get("channel"), 500)
            or optional_text(channel_name, 500)
            or optional_text(metadata.get("uploader"), 500)
        ),
    }


def list_subtitle_tracks(identifier: str, *, include_video_metadata: bool = False):
    metadata = video_metadata(identifier, settings().transcript_timeout)
    tracks = describe_tracks(subtitle_tracks(metadata))
    if include_video_metadata:
        return {"tracks": tracks, **describe_video(metadata)}
    return tracks


def load_transcript(identifier: str, selection: tuple[str, str] | None = None) -> dict:
    config = settings()
    deadline = monotonic() + config.transcript_timeout
    metadata = video_metadata(identifier, config.transcript_timeout)
    duration = metadata["duration"]
    if duration > config.max_video_seconds:
        raise error(422, "video_too_long", max_seconds=config.max_video_seconds)

    tracks = subtitle_tracks(metadata)
    if selection is None:
        selection = next(iter(tracks), None)
    if selection not in tracks:
        raise error(422, "subtitle_track_unavailable" if selection else "subtitles_unavailable")
    language, kind = selection
    remaining = deadline - monotonic()
    if remaining <= 0:
        raise error(504, "transcript_timeout")
    try:
        data = asyncio.run(download_track(tracks[selection]["url"], remaining, config.max_subtitle_bytes))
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
    channel_metadata = load_channel_metadata(metadata.get("channel_id"), deadline)
    details = describe_video(metadata, channel_metadata.get("channel"))
    published_on = details.pop("published_on")
    version_data.update({key: value for key, value in details.items() if value})
    channel_description = optional_text(channel_metadata.get("description"), 1000)
    if channel_description:
        version_data["channel_description"] = channel_description
    version = hashlib.sha256(json.dumps(version_data, sort_keys=True).encode()).hexdigest()
    return {**version_data, "published_on": published_on, "version": version, "subtitle_tracks": describe_tracks(tracks)}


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
