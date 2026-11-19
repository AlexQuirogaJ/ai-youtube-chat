from functools import cache

from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session
from sqlalchemy.pool import NullPool

from .config import secret, settings


class DatabaseConfigurationError(RuntimeError):
    pass


@cache
def engine():
    config = settings()
    url = secret(config.db_secret_arn) if config.db_secret_arn else config.database_url
    if not url.startswith("postgresql+psycopg://"):
        raise DatabaseConfigurationError("Configure a PostgreSQL connection using postgresql+psycopg://")
    connection_url = make_url(url)
    options = connection_url.query.get("options", "")
    return create_engine(
        connection_url, poolclass=NullPool, hide_parameters=True,
        connect_args={
            "connect_timeout": 3,
            "options": f"{options} -c statement_timeout=4000 -c lock_timeout=2000",
        },
    )


def db_session():
    return Session(engine(), expire_on_commit=False)
