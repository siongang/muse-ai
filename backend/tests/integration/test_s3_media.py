"""Optional S3 emulator checks. Run with boto3 and moto installed."""
from uuid import UUID

import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

from app.storage.durable import S3Storage, get_durable_storage, materialized_file, media_key
from app.storage.local_storage import LocalStorage
from app.storage.media_response import media_response
from backend.scripts.dev.transfer_media import registered_keys, transfer_keys
from backend.tests.integration.test_artifact_job_flow import FakeMidiProvider, _fake_convert

moto = pytest.importorskip("moto")


@pytest.fixture
def object_store(tmp_path, monkeypatch):
    monkeypatch.setenv("MUSICAI_STORAGE_BACKEND", "s3")
    monkeypatch.setenv("MUSICAI_S3_BUCKET", "musicai-test")
    monkeypatch.delenv("MUSICAI_S3_ENDPOINT", raising=False)
    monkeypatch.setenv("AWS_DEFAULT_REGION", "us-east-1")
    with moto.mock_aws():
        storage = get_durable_storage(tmp_path / "api")
        storage.client.create_bucket(Bucket=storage.bucket)
        yield storage


def test_separate_scratch_and_ranges(object_store, tmp_path):
    key = "audio/id/converted.wav"
    source = tmp_path / "input.wav"
    source.write_bytes(b"0123456789")
    object_store.publish_file(key, source)
    worker = S3Storage(tmp_path / "worker")
    target = worker.materialize(key, worker.root / "input.wav")
    assert target.read_bytes() == source.read_bytes()
    assert not (object_store.root / key).exists()
    with materialized_file(worker, key) as path:
        assert path.read_bytes() == source.read_bytes()
    assert not path.exists()

    app = FastAPI()

    @app.get("/media")
    def download(request: Request):
        return media_response(object_store, key, request)

    with TestClient(app) as client:
        response = client.get("/media")
        assert response.content == source.read_bytes()
        assert response.headers["accept-ranges"] == "bytes"
        for requested, expected, content_range in [
            ("bytes=2-4", b"234", "bytes 2-4/10"),
            ("bytes=7-", b"789", "bytes 7-9/10"),
            ("bytes=-3", b"789", "bytes 7-9/10"),
        ]:
            response = client.get("/media", headers={"Range": requested})
            assert response.status_code == 206
            assert response.content == expected
            assert response.headers["content-range"] == content_range
            assert int(response.headers["content-length"]) == len(expected)
        invalid = client.get("/media", headers={"Range": "bytes=20-"})
        assert invalid.status_code == 416
        assert invalid.headers["content-range"] == "bytes */10"
    with pytest.raises(FileNotFoundError):
        worker.materialize("audio/missing.wav", worker.root / "missing.wav")
    for invalid in ("/absolute.wav", "../escape.wav", "jobs/a/.attempts/b"):
        with pytest.raises(ValueError):
            media_key(invalid)


def test_waveform_downloads_only_on_cache_miss(app_client, object_store, monkeypatch):
    from app.api.endpoints import project_artifacts
    from app.audio_engine.waveform import WaveformGenerator

    client, root = app_client
    monkeypatch.setattr(project_artifacts.AudioConversionService, "convert_audio_file", _fake_convert(root))
    project = client.post("/api/projects", json={"name": "Waveform"}).json()["id"]
    other = client.post("/api/projects", json={"name": "Other"}).json()["id"]
    source = client.post(f"/api/projects/{project}/artifacts/source-audio",
                         files={"file": ("input.wav", b"original", "audio/wav")})
    assert source.status_code == 201
    artifact = source.json()["artifact_id"]
    url = f"/api/projects/{project}/artifacts/{artifact}/waveform"
    transfers = []
    original = S3Storage.materialize

    def count_download(storage, key, target):
        transfers.append((key, target))
        return original(storage, key, target)

    def generate(path, level):
        assert path.read_bytes() == b"wav"
        return {"level": level, "channels": 1, "duration": 1, "peaks": [{"min": -0.2, "max": 0.5}]}

    monkeypatch.setattr(S3Storage, "materialize", count_download)
    monkeypatch.setattr(WaveformGenerator, "generate_peaks", staticmethod(generate))
    first = client.get(url)
    assert first.status_code == 200
    assert client.get(url + "?level=510").json() == first.json()
    assert client.get(url.replace(project, other)).status_code == 404
    assert len(transfers) == 1
    assert client.get(url + "?level=1024").json()["level"] == 1024
    assert len(transfers) == 2
    (root / "waveforms" / artifact / "peaks_512.json").write_text("{")
    assert client.get(url).json() == first.json()
    assert len(transfers) == 3
    assert all(not path.exists() for _, path in transfers)
    object_store.client.delete_object(Bucket=object_store.bucket, Key=transfers[0][0])
    assert client.get(url).status_code == 404


def test_round_trip_preserves_registered_identity(app_client, object_store, tmp_path, monkeypatch):
    from app.api.endpoints import project_artifacts
    from app.db.session import SessionLocal
    from app.models.artifact import Artifact

    client, root = app_client
    monkeypatch.setenv("MUSICAI_STORAGE_BACKEND", "local")
    monkeypatch.setattr(project_artifacts.AudioConversionService, "convert_audio_file", _fake_convert(root))
    project = client.post("/api/projects", json={"name": "Storage migration"}).json()["id"]
    response = client.post(f"/api/projects/{project}/artifacts/source-audio",
                           files={"file": ("input.wav", b"original", "audio/wav")})
    assert response.status_code == 201
    artifact_id = response.json()["artifact_id"]
    endpoint = f"/api/projects/{project}/artifacts/{artifact_id}"
    original_record = client.get(endpoint).json()
    with SessionLocal() as db:
        keys = registered_keys(db)
        assert len(keys) == 2
        assert db.get(Artifact, UUID(artifact_id)) is not None
    transferred = transfer_keys(keys, LocalStorage(root), object_store, "to-s3")
    assert transferred["copied"] == transferred["verified"] == 2
    assert transfer_keys(keys, LocalStorage(root), object_store, "to-s3")["copied"] == 0

    new_root = tmp_path / "restored"
    restored = transfer_keys(keys, LocalStorage(new_root), object_store, "from-s3")
    assert restored == transferred
    for key in keys:
        assert (new_root / key).read_bytes() == (root / key).read_bytes()
    monkeypatch.setenv("MUSICAI_STORAGE_BACKEND", "s3")
    assert client.get(endpoint).json() == original_record
    assert client.get(endpoint + "/download").content == b"wav"
    assert client.get("/api/audio/files/" + original_record["metadata"]["extra"]["original_storage_path"]).content == b"original"

    # Re-running a migration against diverged media must preserve the destination.
    conflict = new_root / keys[0]
    conflict.write_bytes(b"conflict")
    with pytest.raises(RuntimeError, match="no overwrite"):
        transfer_keys(keys, LocalStorage(new_root), object_store, "from-s3")
    assert conflict.read_bytes() == b"conflict"


def test_interrupted_attempt_never_publishes_partial_artifacts(app_client, object_store, tmp_path, monkeypatch):
    from app.api.endpoints import project_artifacts
    from app.capabilities.provider_catalog import ProviderDescriptor
    from app.db.session import SessionLocal
    from app.jobs import dispatcher
    from app.providers.registry import ProviderRegistry
    from app.tasks.job_tasks import process_audio_job

    client, root = app_client
    monkeypatch.setattr(dispatcher, "STORAGE_ROOT", tmp_path / "worker")
    monkeypatch.setattr(project_artifacts.AudioConversionService, "convert_audio_file", _fake_convert(root))
    monkeypatch.setattr(ProviderDescriptor, "is_available", property(lambda _: True))
    monkeypatch.setattr(ProviderRegistry, "get", classmethod(lambda *_: FakeMidiProvider()))
    monkeypatch.setattr(process_audio_job, "delay", lambda *_: None)
    project = client.post("/api/projects", json={"name": "Retry"}).json()["id"]
    source = client.post(f"/api/projects/{project}/artifacts/source-audio",
                         files={"file": ("input.wav", b"original", "audio/wav")})
    assert source.status_code == 201
    source_id = source.json()["artifact_id"]
    job = client.post(f"/api/projects/{project}/jobs",
                      json={"capability": "midi_transcription", "input": {"input_artifact_id": source_id},
                            "params": {"provider_key": "basic_pitch_v2"}})
    assert job.status_code == 201
    job_id = job.json()["job_id"]
    original = S3Storage.publish_file

    transferred = []

    def interrupted(storage, key, path):
        if key.startswith("jobs/"):
            if transferred:
                raise ConnectionError("disconnected during result transfer")
            transferred.append(key)
        original(storage, key, path)

    monkeypatch.setattr(S3Storage, "publish_file", interrupted)
    with SessionLocal() as db:
        result = dispatcher.JobDispatcher(db).dispatch(UUID(job_id))
    assert result["status"] == "queued"
    assert len(client.get(f"/api/projects/{project}/artifacts").json()) == 1
    objects = object_store.client.list_objects_v2(Bucket=object_store.bucket, Prefix=f"jobs/{job_id}/")
    assert len(objects.get("Contents", [])) == 1
    for obj in objects["Contents"]:
        assert client.get("/api/audio/files/" + obj["Key"]).status_code == 404
    assert not any((tmp_path / "worker").rglob("*.mid"))

    monkeypatch.setattr(S3Storage, "publish_file", original)
    with SessionLocal() as db:
        result = dispatcher.JobDispatcher(db).dispatch(UUID(job_id))
        assert dispatcher.JobDispatcher(db).dispatch(UUID(job_id)) == result
    assert result["status"] == "succeeded"
    assert len(client.get(f"/api/projects/{project}/artifacts").json()) == 3
    for artifact in result["output_artifact_ids"]:
        endpoint = f"/api/projects/{project}/artifacts/{artifact}"
        record = client.get(endpoint).json()
        assert record["parent_artifact_id"] == source_id
        assert record["metadata"]["model_provider_key"] == "basic_pitch_v2"
        assert client.get(endpoint + "/download").status_code == 200


def test_transport_errors_map_to_retryable_failures(object_store, tmp_path, monkeypatch):
    from botocore.exceptions import EndpointConnectionError

    source = tmp_path / "local.wav"
    source.write_bytes(b"audio")

    def broken_transfer(*args, **kwargs):
        raise EndpointConnectionError(endpoint_url="http://local-object-store")

    monkeypatch.setattr(object_store.client, "upload_file", broken_transfer)
    with pytest.raises(ConnectionError, match="transfer interrupted"):
        object_store.publish_file("audio/id/source.wav", source)
    monkeypatch.setattr(object_store.client, "download_file", broken_transfer)
    with pytest.raises(ConnectionError, match="transfer interrupted"):
        object_store.materialize("audio/id/source.wav", tmp_path / "download.wav")


def test_stale_attempt_cannot_upload_over_winner(app_client, object_store, tmp_path, monkeypatch, dummy_audio_upload):
    from concurrent.futures import ThreadPoolExecutor
    from datetime import datetime, timezone
    from threading import Event
    from sqlalchemy import update

    from app.db.session import SessionLocal
    from app.jobs import dispatcher
    from app.models.job import Job
    from backend.tests.integration.test_artifact_job_flow import _prepare_midi_source, _submit_midi_job

    monkeypatch.setattr(dispatcher, "STORAGE_ROOT", tmp_path / "worker")
    first_started = Event()
    resume = Event()
    provider = FakeMidiProvider()
    run = provider.run

    def paused(inputs):
        if not first_started.is_set():
            first_started.set()
            assert resume.wait(10)
        return run(inputs)

    monkeypatch.setattr(provider, "run", paused)
    client, root, source = _prepare_midi_source(app_client, dummy_audio_upload, monkeypatch, provider)
    job_id = _submit_midi_job(client, root, source)

    def deliver():
        with SessionLocal() as db:
            return dispatcher.JobDispatcher(db).dispatch(UUID(job_id))

    with ThreadPoolExecutor() as pool:
        first = pool.submit(deliver)
        try:
            assert first_started.wait(10)
            with SessionLocal.begin() as db:
                db.execute(update(Job).where(Job.id == UUID(job_id)).values(
                    lease_expires_at=datetime(2000, 1, 1, tzinfo=timezone.utc),
                ))
            second = deliver()
            assert second["status"] == "succeeded"
        finally:
            resume.set()
        assert first.result(timeout=10) == second
    artifacts = client.get(root + "/artifacts").json()
    expected_keys = {artifact["storage_path"] for artifact in artifacts if artifact["producing_job_id"] == job_id}
    actual = object_store.client.list_objects_v2(Bucket=object_store.bucket, Prefix=f"jobs/{job_id}/")
    assert expected_keys == {item["Key"] for item in actual["Contents"]}
    assert len(expected_keys) == 2
