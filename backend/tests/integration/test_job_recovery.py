"""Recovery repairs delivery only. The original claim and fence control execution."""
from datetime import datetime, timedelta, timezone
from threading import Event
from unittest.mock import MagicMock
from uuid import UUID, uuid4

import pytest
from sqlalchemy import func, select, update

from app.capabilities.provider_catalog import PROVIDERS
from app.db import session
from app.jobs import recovery
from app.jobs.claims import JobClaims, LEASE_SECONDS, MAX_ATTEMPTS
from app.models.job import Job
from app.tasks.job_tasks import process_audio_job
from test_artifact_job_flow import FakeMidiProvider, _prepare_midi_source, _submit_midi_job

BASIC = PROVIDERS["midi_transcription", "basic_pitch_v2"]
PIANO = PROVIDERS["midi_transcription", "transkun_v2"]
PAST = datetime(2000, 1, 1, tzinfo=timezone.utc)


@pytest.fixture
def pending(app_client, dummy_audio_upload, monkeypatch):
    client, root, source = _prepare_midi_source(app_client, dummy_audio_upload, monkeypatch, FakeMidiProvider())
    job_id = UUID(_submit_midi_job(client, root, source))
    broker = MagicMock()
    broker.__enter__.return_value = broker
    broker.llen.return_value = 0
    monkeypatch.setattr(recovery, "readiness_client", lambda: broker)
    publish = MagicMock()
    monkeypatch.setattr(process_audio_job, "apply_async", publish)
    monkeypatch.setenv("MUSICAI_ISOLATED_WORKERS", "1")
    monkeypatch.setenv("MUSICAI_WORKER_PROVIDER", BASIC.provider_key)
    return job_id, broker, publish


def change(job_id, **values):
    with session.SessionLocal.begin() as db:
        db.execute(update(Job).where(Job.id == job_id).values(updated_at=PAST, **values))


def test_only_missing_pinned_delivery_is_republished(pending):
    job_id, broker, publish = pending
    assert recovery.recover_one(BASIC) is None  # Allow the original enqueue to finish.
    change(job_id)
    assert recovery.recover_one(PIANO) is None
    broker.llen.return_value = 1
    assert recovery.recover_one(BASIC) is None
    broker.llen.return_value = 0
    assert recovery.recover_one(BASIC) == job_id
    assert recovery.recover_one(BASIC) is None
    publish.assert_called_once_with(args=[str(job_id)], queue="provider.basic_pitch_v2", retry=False)
    with session.SessionLocal() as db:
        assert db.get(Job, job_id).attempt_count == 0


def test_publish_failure_is_retried_without_spending_attempts(pending):
    job_id, _, publish = pending
    change(job_id)
    publish.side_effect = ConnectionError("offline")
    with pytest.raises(ConnectionError):
        recovery.recover_one(BASIC)
    assert recovery.recover_one(BASIC) is None
    publish.side_effect = None
    change(job_id)
    assert recovery.recover_one(BASIC) == job_id
    with session.SessionLocal() as db:
        job = db.get(Job, job_id)
        assert (job.status, job.attempt_count) == ("queued", 0)


@pytest.mark.parametrize("status", ["succeeded", "failed"])
def test_never_resurrect_terminal_jobs(pending, status):
    job_id, _, publish = pending
    change(job_id, status=status)
    assert recovery.recover_one(BASIC) is None
    publish.assert_not_called()


def test_renewal_respects_owner_expiry_and_attempt_limit(pending):
    job_id, _, publish = pending
    with session.SessionLocal() as db:
        claims = JobClaims(db)
        token = claims.claim(job_id)
        now = db.scalar(select(func.now()))
        assert db.get(Job, job_id).lease_expires_at - now <= timedelta(seconds=LEASE_SECONDS)
        db.rollback()
        change(job_id, lease_expires_at=now + timedelta(seconds=20))
        assert recovery.recover_one(BASIC) is None
        assert not claims.renew(job_id, uuid4())
        assert claims.renew(job_id, token)
        db.commit()
        assert db.get(Job, job_id).lease_expires_at >= now + timedelta(seconds=LEASE_SECONDS)
        db.rollback()
        change(job_id, lease_expires_at=PAST)
        assert not claims.renew(job_id, token)
        db.rollback()
        assert recovery.recover_one(BASIC) == job_id
        second = claims.claim(job_id)
        assert second and second != token
        assert not claims.renew(job_id, token)
        assert not claims.fence(job_id, token, status="succeeded")
        db.rollback()
        change(job_id, lease_expires_at=PAST, attempt_count=MAX_ATTEMPTS)
        assert claims.claim(job_id) is None
        assert db.get(Job, job_id).status == "failed"
        assert publish.call_count == 1


def test_dispatcher_renews_while_provider_runs(app_client, dummy_audio_upload, monkeypatch):
    provider = FakeMidiProvider()
    client, root, source = _prepare_midi_source(app_client, dummy_audio_upload, monkeypatch, provider)
    job_id = _submit_midi_job(client, root, source)
    monkeypatch.setenv("MUSICAI_ISOLATED_WORKERS", "1")
    monkeypatch.setenv("MUSICAI_WORKER_PROVIDER", BASIC.provider_key)
    monkeypatch.setattr(recovery, "RENEW_SECONDS", 0.05)
    renew = JobClaims.renew
    run = provider.run
    started, renewed = Event(), Event()

    def observe(claims, job, token):
        result = renew(claims, job, token)
        if result and started.is_set():
            renewed.set()
        return result

    def wait_for_renewal(inputs):
        started.set()
        assert renewed.wait(5)
        return run(inputs)

    monkeypatch.setattr(JobClaims, "renew", observe)
    monkeypatch.setattr(provider, "run", wait_for_renewal)
    assert process_audio_job.run(job_id)["status"] == "succeeded"
    assert renewed.is_set()
    with session.SessionLocal() as db:
        job = db.get(Job, UUID(job_id))
        assert job.attempt_count == 1 and job.lease_expires_at is None
