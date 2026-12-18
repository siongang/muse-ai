"""Provider availability is governed by execution leases in isolated deployments."""
from unittest.mock import MagicMock

from redis.exceptions import ConnectionError

from app.capabilities import provider_catalog, worker_runtime


class FakeReadinessClient:
    """A small broker double with explicit expiry and atomic owner deletion."""

    def __init__(self):
        self.values = {}
        self.now = 0

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def set(self, key, owner, *, ex):
        self.values[key] = (owner, self.now + ex)

    def exists(self, key):
        record = self.values.get(key)
        return bool(record and record[1] > self.now)

    def get(self, key):
        return self.values[key][0].encode() if self.exists(key) else None

    def eval(self, script, numkeys, key, owner):
        assert numkeys == 1  # Revoke only the selected lease.
        if self.exists(key) and self.values[key][0] == owner:
            del self.values[key]
            return 1
        return 0


def test_worker_readiness_isolated_from_api_runtime(monkeypatch):
    monkeypatch.setenv("MUSICAI_ISOLATED_WORKERS", "1")
    monkeypatch.setattr(provider_catalog, "find_spec", MagicMock(
        side_effect=AssertionError("API tried to inspect local model packages"),
    ))
    broker = FakeReadinessClient()
    monkeypatch.setattr(worker_runtime, "readiness_client", lambda: broker)
    piano = provider_catalog.PROVIDERS[("midi_transcription", "transkun_v2")]
    stems = provider_catalog.PROVIDERS[("stem_separation", "demucs_htdemucs")]
    basic = provider_catalog.PROVIDERS[("midi_transcription", "basic_pitch_v2")]
    assert not piano.is_available
    lease = worker_runtime.WorkerReadiness(piano.provider_key)
    lease.refresh()
    assert piano.is_available
    assert not stems.is_available
    assert not basic.is_available
    broker.now += worker_runtime.READINESS_TTL
    assert not piano.is_available


def test_renew_and_revoke_worker_lease(monkeypatch):
    broker = FakeReadinessClient()
    monkeypatch.setattr(worker_runtime, "readiness_client", lambda: broker)
    first = worker_runtime.WorkerReadiness("transkun_v2")
    second = worker_runtime.WorkerReadiness("transkun_v2")
    stem = worker_runtime.WorkerReadiness("demucs_htdemucs")
    first.refresh()
    stem.refresh()
    broker.now += worker_runtime.READINESS_TTL - 1
    second.refresh()
    first.close()
    assert worker_runtime.worker_available("transkun_v2")
    assert worker_runtime.worker_available("demucs_htdemucs")
    second.close()
    assert not worker_runtime.worker_available("transkun_v2")
    assert worker_runtime.worker_available("demucs_htdemucs")


def test_broker_unavailable_fails_closed(monkeypatch):
    monkeypatch.setattr(worker_runtime, "readiness_client", MagicMock(side_effect=ConnectionError))
    assert not worker_runtime.worker_available("transkun_v2")


def test_container_health_requires_own_validated_worker(monkeypatch, tmp_path):
    broker = FakeReadinessClient()
    monkeypatch.setattr(worker_runtime, "readiness_client", lambda: broker)
    owner_file = tmp_path / "readiness"
    monkeypatch.setattr(worker_runtime, "readiness_owner_file", lambda key: owner_file)
    previous = worker_runtime.WorkerReadiness("transkun_v2")
    current = worker_runtime.WorkerReadiness("transkun_v2")
    previous.refresh()
    assert not worker_runtime.worker_instance_available("transkun_v2")
    owner_file.write_text(current.owner)
    assert not worker_runtime.worker_instance_available("transkun_v2")
    current.refresh()
    assert worker_runtime.worker_instance_available("transkun_v2")
