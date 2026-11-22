import asyncio
import hashlib
import json
import math
import os
import re
import signal
import subprocess
import sys
from contextlib import contextmanager
from datetime import date
from pathlib import Path
from shutil import copyfileobj
from tempfile import TemporaryDirectory
from time import monotonic
from urllib.parse import parse_qs, urlsplit

import httpx

from .config import Settings, settings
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
                option = {"url": url, "code": code, "locale": locale, "name": optional_text(track.get("name"), 120)}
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


@contextmanager
def temporary_youtube_cookies(source: Path | None):
    try:
        cookies = source.open("rb") if source else None
    except FileNotFoundError:
        cookies = None
    except OSError:
        raise error(503, "transcript_unavailable") from None
    if cookies is None:
        yield None
        return

    with cookies, TemporaryDirectory() as directory:
        path = Path(directory) / "youtube.cookies.txt"
        try:
            with path.open("wb") as target:
                copyfileobj(cookies, target)
        except OSError:
            raise error(503, "transcript_unavailable") from None
        yield path


def run_yt_dlp(timeout: float, *options: str, file_limit: int | None = None) -> bytes:
    launcher = [sys.executable, "-m", "yt_dlp"]
    if file_limit is not None:
        # Limit even downloads with no Content-Length. Apply the limit only in the child process.
        launcher = [sys.executable, "-c", """
import resource
import runpy
import sys

limit = int(sys.argv.pop(1))
resource.setrlimit(resource.RLIMIT_FSIZE, (limit, limit))
runpy.run_module("yt_dlp", run_name="__main__", alter_sys=True)
""", str(file_limit)]
    command = [
        *launcher, "--ignore-config",
        "--skip-download", "--no-warnings", "--no-progress", "--no-cache-dir", "--no-plugin-dirs",
        "--no-js-runtimes", "--js-runtimes", "node",
        "--socket-timeout", "5", "--retries", "0", "--extractor-retries", "0",
        *options,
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
    return stdout


def yt_dlp_metadata(url: str, timeout: float, *options: str) -> dict:
    metadata = json.loads(run_yt_dlp(timeout, *options, url))
    if not isinstance(metadata, dict):
        raise ValueError("Expected yt-dlp metadata")
    return metadata


def optional_text(value: object, limit: int) -> str | None:
    if isinstance(value, str):
        return value.replace("\x00", "").strip()[:limit] or None
    return None


def load_channel_metadata(channel_id: object, deadline: float, *options: str) -> dict:
    if not isinstance(channel_id, str) or not re.fullmatch(r"UC[A-Za-z0-9_-]{22}", channel_id):
        return {}
    remaining = min(3, deadline - monotonic())
    if remaining <= 0:
        return {}
    try:
        metadata = yt_dlp_metadata(
            f"https://www.youtube.com/channel/{channel_id}/about", remaining,
            *options,
            "--flat-playlist", "--playlist-items", "0", "--print", "playlist:%(.{channel_id,channel,description})j",
        )
    except (subprocess.SubprocessError, ValueError, OSError):
        return {}
    return metadata if metadata.get("channel_id") == channel_id else {}


def yt_dlp_error(stderr: bytes):
    stderr = stderr.lower()
    if b"http error 429" in stderr or b"sign in to confirm" in stderr:
        return error(503, "video_provider_unavailable")
    if any(marker in stderr for marker in (b"private video", b"video unavailable", b"members-only")):
        return error(422, "video_unavailable")
    return error(503, "transcript_unavailable")


def video_metadata(identifier: str, timeout: float, *options: str) -> dict:
    try:
        result = yt_dlp_metadata(
            f"https://www.youtube.com/watch?v={identifier}", timeout,
            *options,
            "--no-playlist", "--print",
            '{"video":%(.{id,title,description,channel,channel_id,uploader,upload_date,release_date,release_timestamp,'
            'duration,subtitles,automatic_captions,live_status,availability})j,'
            '"formats":%(formats.:.{language,language_preference}|[])j}',
        )
        metadata = {**result["video"], "formats": result["formats"]}
    except subprocess.TimeoutExpired:
        raise error(504, "transcript_timeout") from None
    except subprocess.CalledProcessError as exc:
        raise yt_dlp_error(exc.stderr) from None
    except (ValueError, OSError, KeyError, TypeError):
        raise error(503, "transcript_unavailable") from None

    duration = metadata.get("duration")
    if (
        metadata.get("id") != identifier or metadata.get("live_status") in {"is_live", "is_upcoming"}
        or not isinstance(duration, (int, float)) or not math.isfinite(duration) or duration <= 0
        or (options and metadata.get("availability") not in {"public", "unlisted"})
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
    config = settings()
    with temporary_youtube_cookies(config.youtube_cookies_file) as cookies:
        options = ("--cookies", str(cookies)) if cookies else ()
        metadata = video_metadata(identifier, config.transcript_timeout, *options)
    tracks = describe_tracks(subtitle_tracks(metadata))
    if include_video_metadata:
        return {"tracks": tracks, **describe_video(metadata)}
    return tracks


def load_transcript(identifier: str, selection: tuple[str, str] | None = None) -> dict:
    config = settings()
    with temporary_youtube_cookies(config.youtube_cookies_file) as cookies:
        return extract_transcript(identifier, selection, config, cookies)


def extract_transcript(identifier: str, selection: tuple[str, str] | None, config: Settings, cookies: Path | None) -> dict:
    deadline = monotonic() + config.transcript_timeout
    options = ("--cookies", str(cookies)) if cookies else ()
    metadata = video_metadata(identifier, config.transcript_timeout, *options)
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
        track = tracks[selection]
        if cookies:
            data = download_authenticated_track(
                identifier, track["code"], kind, cookies, remaining, config.max_subtitle_bytes,
            )
        else:
            data = asyncio.run(download_track(track["url"], remaining, config.max_subtitle_bytes))
        segments = normalize(json.loads(data), duration)
    except (TimeoutError, httpx.TimeoutException, subprocess.TimeoutExpired):
        raise error(504, "transcript_timeout") from None
    except (httpx.HTTPError, OSError, ValueError, TypeError, AttributeError):
        raise error(503, "transcript_unavailable") from None
    if not segments:
        raise error(422, "subtitles_unavailable")

    version_data = {
        "video_id": identifier, "title": str(metadata.get("title") or identifier).replace("\x00", "")[:500],
        "duration": duration, "language": language[:50], "kind": kind, "segments": segments,
    }
    channel_metadata = load_channel_metadata(metadata.get("channel_id"), deadline, *options)
    details = describe_video(metadata, channel_metadata.get("channel"))
    published_on = details.pop("published_on")
    version_data.update({key: value for key, value in details.items() if value})
    channel_description = optional_text(channel_metadata.get("description"), 1000)
    if channel_description:
        version_data["channel_description"] = channel_description
    version = hashlib.sha256(json.dumps(version_data, sort_keys=True).encode()).hexdigest()
    return {**version_data, "published_on": published_on, "version": version, "subtitle_tracks": describe_tracks(tracks)}


def download_authenticated_track(
    identifier: str, code: str, kind: str, cookies: Path, timeout: float, max_bytes: int,
) -> bytes:
    directory = cookies.parent
    subtitle = directory / f"subtitle.{code}.json3"
    try:
        run_yt_dlp(
            timeout, "--no-playlist", "--cookies", str(cookies),
            "--match-filter", f"id = {identifier} & availability ~= '^(public|unlisted)$'",
            "--write-auto-subs" if kind == "automatic" else "--write-subs",
            "--sub-langs", f"^{re.escape(code)}$", "--sub-format", "json3",
            "--no-part", "--output", str(directory / "subtitle.%(ext)s"),
            f"https://www.youtube.com/watch?v={identifier}", file_limit=max(max_bytes, cookies.stat().st_size) + 1,
        )
    except subprocess.CalledProcessError as exc:
        if subtitle.exists() and subtitle.stat().st_size > max_bytes:
            raise error(422, "transcript_too_large") from None
        raise yt_dlp_error(exc.stderr) from None
    if not subtitle.is_file():
        raise error(503, "transcript_unavailable")
    with subtitle.open("rb") as source:
        data = source.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise error(422, "transcript_too_large")
    return data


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
