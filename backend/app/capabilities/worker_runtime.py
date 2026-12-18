"""Broker-backed execution availability for isolated worker deployments."""
import os
from pathlib import Path
from tempfile import gettempdir
from uuid import uuid4

from redis import Redis
from redis.exceptions import RedisError

READINESS_TTL = 45
HEARTBEAT_INTERVAL = 10


def isolated_workers() -> bool:
    return os.getenv("MUSICAI_ISOLATED_WORKERS") == "1"


def provider_queue(provider_key: str) -> str:
    return f"provider.{provider_key}"


def readiness_key(provider_key: str) -> str:
    return f"musicai:ready:{provider_key}"


def readiness_owner_file(provider_key: str) -> Path:
    # Private process-local state; only the worker's own health check reads it.
    return Path(gettempdir()) / f"musicai-ready-{provider_key}"


def worker_instance_available(provider_key: str) -> bool:
    try:
        owner = readiness_owner_file(provider_key).read_text()
        with readiness_client() as client:
            lease = client.get(readiness_key(provider_key))
            return lease is not None and lease.decode("utf-8") == owner
    except (OSError, RedisError):
        return False


def readiness_client() -> Redis:
    from app.celery_app import REDIS_URL

    return Redis.from_url(REDIS_URL, socket_connect_timeout=2, socket_timeout=2)


def worker_available(provider_key: str) -> bool:
    try:
        with readiness_client() as client:
            return bool(client.exists(readiness_key(provider_key)))
    except RedisError:
        return False


class WorkerReadiness:
    """A renewable provider-specific lease owned by one worker instance."""

    def __init__(self, provider_key: str):
        self.key = readiness_key(provider_key)
        self.owner = uuid4().hex

    def refresh(self) -> None:
        with readiness_client() as client:
            client.set(self.key, self.owner, ex=READINESS_TTL)

    def close(self) -> None:
        # An older worker must not erase a lease renewed by its replacement.
        with readiness_client() as client:
            client.eval(
                "if redis.call('get', KEYS[1]) == ARGV[1] then "
                "return redis.call('del', KEYS[1]) else return 0 end",
                1, self.key, self.owner,
            )
