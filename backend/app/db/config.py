"""Database URL resolution shared by the API, workers, and Alembic."""

import os
from pathlib import Path

from dotenv import dotenv_values


BACKEND_ENV = Path(__file__).resolve().parents[2] / ".env"
DEFAULT_DATABASE_URL = "sqlite:///./test.db"


def get_database_url(default: str = DEFAULT_DATABASE_URL) -> str:
    if "DATABASE_URL" in os.environ:
        return os.environ["DATABASE_URL"]
    return dotenv_values(BACKEND_ENV).get("DATABASE_URL") or default
