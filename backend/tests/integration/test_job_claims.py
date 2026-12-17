"""Verify delivery and publication with independent database sessions."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import subprocess
import sys
from threading import Event
import time
from uuid import UUID
from unittest.mock import Mock

from celery.exceptions import Retry
import pytest
from sqlalchemy import update

from app.models.job import Job
from test_artifact_job_flow import FakeMidiProvider, _prepare_midi_source, _submit_midi_job


def _expire(job_id):
    from app.db.session import SessionLocal

    with SessionLocal.begin() as db:
        db.execute(update(Job).where(Job.id == UUID(job_id)).values(
            lease_expires_at=datetime(2000, 1, 1, tzinfo=timezone.utc),
        ))


def test_concurrent_delivery_and_stale_worker(app_client, dummy_audio_upload, monkeypatch):
    from app.tasks.job_tasks import process_audio_job

    first_started = Event()
    resume_first = Event()
    provider = FakeMidiProvider()
    original_run = provider.run

    def run(inputs):
        if not first_started.is_set():
            first_started.set()
            assert resume_first.wait(10)
        return original_run(inputs)

    monkeypatch.setattr(provider, "run", Mock(side_effect=run))
    client, root, source = _prepare_midi_source(app_client, dummy_audio_upload, monkeypatch, provider)
    job_id = _submit_midi_job(client, root, source)
    jobs_url = f"{root}/jobs/{job_id}"
    retry = Mock(side_effect=Retry())
    monkeypatch.setattr(process_audio_job, "retry", retry)

    with ThreadPoolExecutor() as pool:
        first = pool.submit(process_audio_job.run, job_id)
        try:
            assert first_started.wait(10)
            with pytest.raises(Retry):
                process_audio_job.run(job_id)
            retry.assert_called_once_with(countdown=60)
            assert provider.run.call_count == 1
            assert client.get(jobs_url).json()["status"] == "running"
            assert len(client.get(f"{root}/artifacts").json()) == 1

            _expire(job_id)
            second = process_audio_job.run(job_id)
            assert second["status"] == "succeeded"
        finally:
            resume_first.set()
        assert first.result(timeout=10) == second

    artifacts = client.get(f"{root}/artifacts").json()
    assert {artifact["id"] for artifact in artifacts if artifact["producing_job_id"] == job_id} == (
        set(second["output_artifact_ids"])
    )
    for artifact in artifacts:
        if artifact["producing_job_id"] == job_id:
            assert client.get(f"/api/audio/files/{artifact['storage_path']}").status_code == 200
    assert provider.run.call_count == 2
    assert provider.run.call_args_list[0].args[0].output_dir != provider.run.call_args_list[1].args[0].output_dir


@pytest.mark.parametrize("phase", ["inference", "publication"])
def test_killed_worker_can_be_reclaimed_after_lease_expiry(
    app_client, dummy_audio_upload, monkeypatch, tmp_path, phase,
):
    from app.tasks.job_tasks import process_audio_job

    client, root, source = _prepare_midi_source(app_client, dummy_audio_upload, monkeypatch, FakeMidiProvider())
    job_id = _submit_midi_job(client, root, source)
    ready = tmp_path / "worker-started"
    script = """
from pathlib import Path
import sys
import time
from app.jobs import dispatcher
from app.providers.registry import ProviderRegistry
from app.tasks.job_tasks import process_audio_job
from test_artifact_job_flow import FakeMidiProvider

def pause(path):
    ready = Path(sys.argv[2])
    marker = ready.with_suffix(".tmp")
    marker.write_text(str(path))
    marker.rename(ready)
    time.sleep(30)

class InterruptedProvider(FakeMidiProvider):
    def run(self, inputs):
        if sys.argv[3] == "inference":
            partial = inputs.output_dir / "partial.mid"
            partial.write_bytes(b"incomplete")
            pause(partial)
        return super().run(inputs)

sync_directory = dispatcher._sync_directory

def pause_after_rename(directory):
    sync_directory(directory)
    if directory.name == "results":
        pause(next(directory.glob("*/*")))

if sys.argv[3] == "publication":
    dispatcher._sync_directory = pause_after_rename
ProviderRegistry.get = classmethod(lambda *_: InterruptedProvider())
process_audio_job.run(sys.argv[1])
"""
    backend = Path(__file__).resolve().parents[2]
    env = {**os.environ, "PYTHONPATH": os.pathsep.join((str(backend), str(Path(__file__).parent)))}
    with subprocess.Popen([sys.executable, "-c", script, job_id, str(ready), phase], env=env) as worker:
        try:
            deadline = time.monotonic() + 10
            while not ready.exists() and worker.poll() is None and time.monotonic() < deadline:
                time.sleep(0.02)
            assert ready.exists()
        finally:
            worker.kill()
            worker.wait(timeout=10)

    _, storage = app_client
    partial_path = Path(ready.read_text()).relative_to(storage)
    assert client.get(f"/api/audio/files/{partial_path}").status_code == 404
    assert client.get(f"{root}/jobs/{job_id}").json()["status"] == "running"
    assert len(client.get(f"{root}/artifacts").json()) == 1

    _expire(job_id)
    result = process_audio_job.run(job_id)
    assert result["status"] == "succeeded"
    assert len(result["output_artifact_ids"]) == 2
    restarted = subprocess.check_output(
        [sys.executable, "-c",
         "import json, sys; from app.tasks.job_tasks import process_audio_job; "
         "print(json.dumps(process_audio_job.run(sys.argv[1])))", job_id],
        env=env, timeout=10,
    )
    assert json.loads(restarted) == result


def test_transient_failures_retry_until_attempt_limit(app_client, dummy_audio_upload, monkeypatch):
    from app.jobs.claims import MAX_ATTEMPTS
    from app.tasks.job_tasks import process_audio_job

    provider = FakeMidiProvider()
    monkeypatch.setattr(provider, "run", Mock(side_effect=TimeoutError("temporary failure")))
    client, root, source = _prepare_midi_source(app_client, dummy_audio_upload, monkeypatch, provider)
    job_id = _submit_midi_job(client, root, source)
    monkeypatch.setattr(process_audio_job, "retry", Mock(side_effect=Retry()))

    for _ in range(MAX_ATTEMPTS - 1):
        with pytest.raises(Retry):
            process_audio_job.run(job_id)
        assert client.get(f"{root}/jobs/{job_id}").json()["status"] == "queued"

    result = process_audio_job.run(job_id)
    assert result == {"status": "failed", "error": "temporary failure"}
    assert process_audio_job.run(job_id) == result
    assert provider.run.call_count == MAX_ATTEMPTS
    assert len(client.get(f"{root}/artifacts").json()) == 1


def test_failed_publication_does_not_expose_promoted_files(app_client, dummy_audio_upload, monkeypatch):
    from app.jobs import dispatcher
    from app.tasks.job_tasks import process_audio_job

    client, root, source = _prepare_midi_source(app_client, dummy_audio_upload, monkeypatch, FakeMidiProvider())
    job_id = _submit_midi_job(client, root, source)
    original_sync = dispatcher._sync_directory
    promoted = []

    def fail_after_rename(directory):
        if directory.name == "results":
            promoted.extend(directory.glob("*/*"))
            raise OSError("simulated publication interruption")
        original_sync(directory)

    monkeypatch.setattr(dispatcher, "_sync_directory", fail_after_rename)
    assert process_audio_job.run(job_id)["status"] == "failed"
    assert len(promoted) == 2
    assert len(client.get(f"{root}/artifacts").json()) == 1
    _, storage = app_client
    for path in promoted:
        assert client.get(f"/api/audio/files/{path.relative_to(storage)}").status_code == 404
