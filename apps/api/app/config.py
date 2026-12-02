from functools import cache
from pathlib import Path
from re import fullmatch
from typing import Literal
from urllib.parse import urlsplit

import boto3
from botocore.config import Config as AwsConfig
from pydantic import PositiveInt, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = ""
    db_secret_arn: str = ""
    web_origin: str = "http://localhost:5173"
    google_client_id: str = ""
    google_allowed_subjects: frozenset[str] = frozenset()
    google_allowed_emails: frozenset[str] = frozenset()
    youtube_cookies_file: Path | None = None
    transcript_timeout: PositiveInt = 18
    max_video_seconds: PositiveInt = 14_400
    max_subtitle_bytes: PositiveInt = 4_194_304
    openrouter_api_key: str = ""
    openrouter_secret_arn: str = ""
    openrouter_model: str = ""
    openrouter_provider: str = ""
    openrouter_parallel_mode: Literal["basic", "fast"] = "basic"
    gemini_api_key: str = ""
    gemini_embedding_model: str = "gemini-embedding-001"
    rag_chunk_seconds: PositiveInt = 15
    rag_max_results: PositiveInt = 20
    rag_cache_max_bytes: PositiveInt = 1_000_000_000
    rag_timeout: PositiveInt = 45
    model_context_window: PositiveInt | None = None
    max_context_tokens: PositiveInt = 150_000
    max_output_tokens: PositiveInt = 3_500
    daily_user_requests: PositiveInt = 15
    daily_global_requests: PositiveInt = 100
    generation_timeout: PositiveInt = 22
    max_concurrent_generations: PositiveInt = 4
    max_concurrent_extractions: PositiveInt = 3

    @field_validator("google_allowed_emails")
    @classmethod
    def validate_google_allowed_emails(cls, emails: frozenset[str]) -> frozenset[str]:
        normalized = frozenset(email.strip().lower() for email in emails)
        if any(not fullmatch(r"[^\s@]+@gmail\.com", email) for email in normalized):
            raise ValueError("GOOGLE_ALLOWED_EMAILS must contain @gmail.com addresses")
        return normalized

    @model_validator(mode="after")
    def validate_config(self):
        origin = urlsplit(self.web_origin)
        if (
            origin.scheme not in {"http", "https"} or not origin.hostname
            or origin.path or origin.query or origin.fragment or origin.username
        ):
            raise ValueError("WEB_ORIGIN must be a single origin without a trailing slash")
        if origin.scheme == "http" and origin.hostname not in {"localhost", "127.0.0.1", "::1"}:
            raise ValueError("WEB_ORIGIN must use HTTPS outside local development")
        if self.openrouter_model and (
            not self.model_context_window
            or self.max_context_tokens + self.max_output_tokens > self.model_context_window
        ):
            raise ValueError("The configured input and output must fit MODEL_CONTEXT_WINDOW")
        if max(self.transcript_timeout, self.generation_timeout) > 24:
            raise ValueError("Upstream timeouts must leave headroom for HTTP API")
        if not fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", self.gemini_embedding_model):
            raise ValueError("GEMINI_EMBEDDING_MODEL must be a Gemini model ID")
        if self.rag_timeout > 60:
            raise ValueError("RAG_TIMEOUT must leave headroom for turn generation")
        return self

    @property
    def secure_cookies(self):
        return self.web_origin.startswith("https://")


@cache
def secret(arn: str) -> str:
    config = AwsConfig(connect_timeout=2, read_timeout=3, retries={"total_max_attempts": 1})
    client = boto3.client("secretsmanager", config=config)
    return client.get_secret_value(SecretId=arn).get("SecretString", "")


@cache
def settings() -> Settings:
    return Settings()
