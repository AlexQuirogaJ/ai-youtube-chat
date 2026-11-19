from functools import cache
from urllib.parse import urlsplit

import boto3
from botocore.config import Config as AwsConfig
from pydantic import PositiveInt, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = ""
    db_secret_arn: str = ""
    web_origin: str = "http://localhost:5173"
    google_client_id: str = ""
    google_allowed_subjects: frozenset[str] = frozenset()
    subtitle_languages: tuple[str, ...] = ("es", "en")
    transcript_timeout: PositiveInt = 18
    max_video_seconds: PositiveInt = 14_400
    max_subtitle_bytes: PositiveInt = 524_288
    openrouter_api_key: str = ""
    openrouter_secret_arn: str = ""
    openrouter_model: str = ""
    model_context_window: PositiveInt | None = None
    max_context_tokens: PositiveInt = 24_000
    max_output_tokens: PositiveInt = 1_200
    daily_user_requests: PositiveInt = 15
    daily_global_requests: PositiveInt = 100
    generation_timeout: PositiveInt = 22
    max_concurrent_generations: PositiveInt = 4
    max_concurrent_extractions: PositiveInt = 3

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
        if not self.subtitle_languages:
            raise ValueError("SUBTITLE_LANGUAGES must contain at least one language")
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
