from __future__ import annotations

from logging.config import fileConfig

from alembic import context
from sqlalchemy import create_engine, pool

from app.db.base import Base
from app.db.config import get_database_url
from app.models import AgentStep, Artifact, AudioSession, Job, Project, Session  # noqa: F401

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def run_migrations_online() -> None:
    url = get_database_url(config.get_main_option("sqlalchemy.url"))
    engine = create_engine(url, poolclass=pool.NullPool)
    with engine.begin() as connection:
        # Python 3.11's SQLite driver does not begin a transaction for DDL.
        if connection.dialect.name == "sqlite":
            connection.exec_driver_sql("BEGIN")
        context.configure(connection=connection, target_metadata=target_metadata, compare_type=True)
        context.run_migrations()


if context.is_offline_mode():
    raise RuntimeError("Run these migrations online so Alembic can inspect the existing schema.")
else:
    run_migrations_online()
